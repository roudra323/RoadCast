"""Tests for TomTom commercial truck routing, exact-weight caching, and detour fallback."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from django.core.cache import cache
from django.test import override_settings

from routing.api.exceptions import (
    UpstreamRateLimitError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)
from routing.services.tomtom import compute_gross_weight_kg, fetch_truck_routes
from routing.services.tomtom_routing import DETOURS_UNCHECKED
from routing.types import LatLon, LocationInput, RouteFetchOutcome


@pytest.fixture(autouse=True)
def _clear_route_cache() -> None:
    """Clear Django cache between routing tests."""
    cache.clear()


def _origin_la() -> LocationInput:
    """Los Angeles origin used by the routing tests."""
    return LocationInput(lat=34.0522, lon=-118.2437, label="Los Angeles, CA")


def _dest_denver() -> LocationInput:
    """Denver destination used by the routing tests."""
    return LocationInput(lat=39.7392, lon=-104.9903, label="Denver, CO")


def _build_route_json(
    points: list[tuple[float, float]],
    *,
    length_m: int,
    travel_sec: int,
    highways: list[str] | None = None,
    split_two_legs: bool = False,
) -> dict[str, object]:
    """Construct a realistic TomTom Routing v1 route JSON item."""
    if split_two_legs and len(points) >= 3:
        mid = len(points) // 2
        legs = [
            {"points": [{"latitude": lat, "longitude": lon} for lat, lon in points[: mid + 1]]},
            {"points": [{"latitude": lat, "longitude": lon} for lat, lon in points[mid:]]},
        ]
    else:
        legs = [{"points": [{"latitude": lat, "longitude": lon} for lat, lon in points]}]

    instructions: list[dict[str, object]] = []
    if highways:
        step = max(1, len(points) // len(highways))
        for idx, hw in enumerate(highways):
            pt_i = min(len(points) - 1, idx * step)
            instructions.append(
                {
                    "pointIndex": pt_i,
                    "routeOffsetInMeters": (length_m * idx) // len(highways),
                    "travelTimeInSeconds": (travel_sec * idx) // len(highways),
                    "roadNumbers": [hw],
                },
            )

    return {
        "summary": {"lengthInMeters": length_m, "travelTimeInSeconds": travel_sec},
        "legs": legs,
        "guidance": {"instructions": instructions},
    }


def _north_corridor() -> list[tuple[float, float]]:
    """Polyline (lat, lon) for a northern LA to Denver corridor."""
    return [
        (34.05, -118.24),
        (35.80, -115.20),
        (37.60, -112.10),
        (39.00, -108.50),
        (39.74, -104.99),
    ]


def _south_corridor() -> list[tuple[float, float]]:
    """Polyline (lat, lon) for a southern LA to Denver corridor."""
    return [
        (34.05, -118.24),
        (34.40, -114.30),
        (35.10, -110.20),
        (36.90, -106.40),
        (39.74, -104.99),
    ]


def _far_north_detour() -> list[tuple[float, float]]:
    """Polyline (lat, lon) for a long northern detour, used as the forced third route."""
    return [
        (34.05, -118.24),
        (37.80, -116.50),
        (40.70, -111.90),
        (41.10, -107.20),
        (39.74, -104.99),
    ]


def test_compute_gross_weight_kg_adds_tare_weight() -> None:
    """Gross vehicle weight equals (35,000 lb tare + cargo lb) converted to rounded kg."""
    assert compute_gross_weight_kg(0) == 15_876
    assert compute_gross_weight_kg(45_000) == 36_287


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_exact_weight_route_caching_and_multi_leg_dedupe(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Same exact weight hits route cache; changed load weight triggers new TomTom call."""
    observed_weights: list[str] = []

    def _fake_get(_self: httpx.Client, _url: str, *, params: dict[str, str]) -> httpx.Response:
        """Check the truck request parameters, record the weight, and return one route."""
        observed_weights.append(params["vehicleWeight"])
        assert params["travelMode"] == "truck"
        assert params["vehicleCommercial"] == "true"
        assert params["maxAlternatives"] == "2"
        return httpx.Response(
            200,
            json={
                "routes": [
                    _build_route_json(
                        _north_corridor(),
                        length_m=1_630_000,
                        travel_sec=54_000,
                        highways=["I-15 N", "I-70 E"],
                        split_two_legs=True,
                    ),
                    _build_route_json(
                        _south_corridor(),
                        length_m=1_710_000,
                        travel_sec=57_000,
                        highways=["I-40 E", "I-25 N"],
                    ),
                    _build_route_json(
                        _far_north_detour(),
                        length_m=1_850_000,
                        travel_sec=61_000,
                        highways=["I-80 E"],
                    ),
                ],
            },
        )

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    depart = datetime.now(tz=UTC) + timedelta(hours=2)

    first = fetch_truck_routes(
        origin=_origin_la(),
        destination=_dest_denver(),
        departure_utc=depart,
        load_weight_lb=42_000,
    )
    second = fetch_truck_routes(
        origin=_origin_la(),
        destination=_dest_denver(),
        departure_utc=depart,
        load_weight_lb=42_000,
    )
    heavier = fetch_truck_routes(
        origin=_origin_la(),
        destination=_dest_denver(),
        departure_utc=depart,
        load_weight_lb=50_000,
    )

    assert len(observed_weights) == 2
    assert observed_weights[0] == str(compute_gross_weight_kg(42_000))
    assert observed_weights[1] == str(compute_gross_weight_kg(50_000))
    assert first.cache_hit is False
    assert second.cache_hit is True
    assert heavier.cache_hit is False
    assert len(first.routes) == 3
    assert first.route_notice is None
    assert first.routes[0].label == "Route A (via I-15 & I-70)"
    # Verify two-leg boundary point (37.60, -112.10) was deduplicated cleanly.
    assert first.routes[0].points.count(LatLon(lat=37.60, lon=-112.10)) == 1


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_via_waypoint_detour_fallback_accepts_fast_distinct_and_rejects_slow_corridor(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When primary yields 2 routes, detour accepts <1.35x distinct routes and rejects >1.35x."""
    detour_travel_sec = 65_000

    def _fake_get(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        """Return two alternatives first, then the forced detour on the follow-up request."""
        if params["maxAlternatives"] == "2":
            return httpx.Response(
                200,
                json={
                    "routes": [
                        _build_route_json(_north_corridor(), length_m=1_630_000, travel_sec=54_000),
                        _build_route_json(_south_corridor(), length_m=1_710_000, travel_sec=57_000),
                    ],
                },
            )
        assert url.count(":") >= 3  # origin:via:dest
        return httpx.Response(
            200,
            json={
                "routes": [
                    _build_route_json(
                        _far_north_detour(),
                        length_m=1_900_000,
                        travel_sec=detour_travel_sec,
                        highways=["I-80 E"],
                    ),
                ],
            },
        )

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    depart = datetime.now(tz=UTC) + timedelta(hours=2)

    accepted = fetch_truck_routes(
        origin=_origin_la(),
        destination=_dest_denver(),
        departure_utc=depart,
        load_weight_lb=25_000,
    )
    assert len(accepted.routes) == 3
    assert accepted.routes[2].is_detour_fallback is True
    assert accepted.routes[2].label == "Route C (Alternative via I-80)"
    assert accepted.route_notice is None

    cache.clear()
    detour_travel_sec = 90_000  # > 1.35 * 54,000 = 72,900 -> rejected
    rejected = fetch_truck_routes(
        origin=_origin_la(),
        destination=_dest_denver(),
        departure_utc=depart,
        load_weight_lb=25_000,
    )
    assert len(rejected.routes) == 2
    assert rejected.route_notice == ("Only 2 different truck routes found between these places.")


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_routing_errors_never_leak_api_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Timeout, 429, and 500 map to clean domain exceptions without exposing TOMTOM_API_KEY."""
    depart = datetime.now(tz=UTC) + timedelta(hours=1)

    def _timeout(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        """Simulate a TomTom read timeout."""
        req = httpx.Request("GET", f"{url}?key={params['key']}")
        raise httpx.ReadTimeout("timeout", request=req)

    monkeypatch.setattr(httpx.Client, "get", _timeout)
    with pytest.raises(UpstreamTimeoutError) as timeout_exc:
        fetch_truck_routes(
            origin=_origin_la(),
            destination=_dest_denver(),
            departure_utc=depart,
            load_weight_lb=30_000,
        )
    assert "secret-test-tomtom-key" not in str(timeout_exc.value)

    def _rate_limit(_self: httpx.Client, _url: str, *, params: dict[str, str]) -> httpx.Response:
        """Simulate TomTom rate limiting with HTTP 429."""
        assert "key" in params
        return httpx.Response(429)

    monkeypatch.setattr(httpx.Client, "get", _rate_limit)
    with pytest.raises(UpstreamRateLimitError) as rate_exc:
        fetch_truck_routes(
            origin=_origin_la(),
            destination=_dest_denver(),
            departure_utc=depart,
            load_weight_lb=30_000,
        )
    assert "secret-test-tomtom-key" not in str(rate_exc.value)

    def _bad_status(_self: httpx.Client, _url: str, *, params: dict[str, str]) -> httpx.Response:
        """Simulate TomTom being unavailable with HTTP 503."""
        assert "key" in params
        return httpx.Response(503)

    monkeypatch.setattr(httpx.Client, "get", _bad_status)
    with pytest.raises(UpstreamServiceError) as err_exc:
        fetch_truck_routes(
            origin=_origin_la(),
            destination=_dest_denver(),
            departure_utc=depart,
            load_weight_lb=30_000,
        )
    assert "secret-test-tomtom-key" not in str(err_exc.value)


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_failed_detour_lookup_is_not_cached_as_no_other_route(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A rate-limited detour says so, and the next analysis asks TomTom again."""
    detour_status = 429
    primary_calls = 0

    def _fake_get(_self: httpx.Client, _url: str, *, params: dict[str, str]) -> httpx.Response:
        """Return one route, then fail every detour lookup with detour_status."""
        nonlocal primary_calls
        if params["maxAlternatives"] != "2":
            return httpx.Response(detour_status)
        primary_calls += 1
        route = _build_route_json(_north_corridor(), length_m=1_630_000, travel_sec=54_000)
        return httpx.Response(200, json={"routes": [route]})

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    depart = datetime.now(tz=UTC) + timedelta(hours=2)

    def _fetch() -> RouteFetchOutcome:
        return fetch_truck_routes(
            origin=_origin_la(),
            destination=_dest_denver(),
            departure_utc=depart,
            load_weight_lb=25_000,
        )

    assert _fetch().route_notice == DETOURS_UNCHECKED
    detour_status = 400  # TomTom's "no such route" is a real answer, so it may be cached.
    assert _fetch().route_notice == "Only 1 different truck route found between these places."
    assert _fetch().cache_hit is True
    assert primary_calls == 2
