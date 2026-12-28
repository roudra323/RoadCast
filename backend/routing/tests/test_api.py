"""Tests for DRF API views, strict request serializers, and JSON exception handling."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APIClient

from routing.api.exceptions import UpstreamServiceError, UpstreamTimeoutError, api_exception_handler
from routing.api.serializers import AnalyzeRouteRequestSerializer
from routing.services.analysis_facts import load_analysis_facts
from routing.services.weather import reset_weather_quota_window


@pytest.fixture(autouse=True)
def _clear_django_cache() -> None:
    """Ensure every API test starts with a clean Django cache and clean weather quota."""
    cache.clear()
    reset_weather_quota_window()


def _valid_analyze_payload() -> dict[str, object]:
    """Return a valid baseline POST /api/routes/analyze payload."""
    return {
        "origin": {"lat": 34.0522, "lon": -118.2437, "label": "Los Angeles, CA"},
        "destination": {"lat": 39.7392, "lon": -104.9903, "label": "Denver, CO"},
        "departure_local": "2026-12-08T08:00",
        "load_weight_lb": 42000,
        "interval_miles": 25,
        "apply_hos_breaks": False,
        "demo_storm_mode": False,
    }


def test_health_endpoint_returns_ok() -> None:
    """GET /api/health returns 200 {'status': 'ok'} for container probes."""
    client = APIClient()
    response = client.get("/api/health")

    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {"status": "ok"}


def test_analyze_serializer_builds_immutable_command() -> None:
    """Valid payload deserializes cleanly into a frozen AnalyzeTripCommand."""
    serializer = AnalyzeRouteRequestSerializer(data=_valid_analyze_payload())
    assert serializer.is_valid(), serializer.errors

    command = serializer.to_command(include_debug=True)
    assert command.origin.label == "Los Angeles, CA"
    assert command.destination.label == "Denver, CO"
    assert command.load_weight_lb == 42000
    assert command.interval_miles == 25
    assert command.include_debug is True


@pytest.mark.parametrize(
    ("field_override", "expected_field"),
    [
        ({"load_weight_lb": -1}, "load_weight_lb"),
        ({"load_weight_lb": 150_001}, "load_weight_lb"),
        ({"interval_miles": 15}, "interval_miles"),
        ({"departure_local": "2026-12-08T08:00:00Z"}, "departure_local"),
        ({"departure_local": "2026-12-08T08:00+06:00"}, "departure_local"),
        ({"origin": {"lat": 95.0, "lon": -118.24, "label": "Invalid Lat"}}, "origin"),
        ({"destination": {"lat": 39.73, "lon": -185.0, "label": "Invalid Lon"}}, "destination"),
    ],
)
def test_analyze_serializer_rejects_out_of_bounds_inputs(
    field_override: dict[str, object],
    expected_field: str,
) -> None:
    """Out-of-bounds coordinates, weights, intervals, and browser-offset timestamps fail fast."""
    payload = {**_valid_analyze_payload(), **field_override}
    serializer = AnalyzeRouteRequestSerializer(data=payload)

    assert not serializer.is_valid()
    assert expected_field in serializer.errors


def test_geocode_endpoint_rejects_missing_query() -> None:
    """GET /api/geocode without ?q= returns normalized 400 validation_error JSON."""
    client = APIClient()
    response = client.get("/api/geocode")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    assert "q" in body["error"]["details"]


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_geocode_endpoint_returns_timezone_enriched_matches_and_caches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /api/geocode enriches TomTom matches with offline timezones and caches repeats."""
    call_count = 0

    def _fake_get(
        _self: httpx.Client,
        url: str,
        *,
        params: dict[str, str],
    ) -> httpx.Response:
        """Stand in for TomTom geocoding: count calls and return one Denver match."""
        nonlocal call_count
        call_count += 1
        assert "Denver" in url
        assert params["key"] == "secret-test-tomtom-key"
        return httpx.Response(
            status_code=200,
            json={
                "results": [
                    {
                        "address": {
                            "freeformAddress": "Denver, CO",
                            "country": "United States",
                        },
                        "position": {"lat": 39.738453, "lon": -104.984853},
                    },
                    {
                        "address": {
                            "freeformAddress": "Denver, CO",
                            "country": "United States",
                        },
                        "position": {"lat": 39.738453, "lon": -104.984853},
                    },
                ],
            },
        )

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    client = APIClient()

    first = client.get("/api/geocode", {"q": "Denver"})
    second = client.get("/api/geocode", {"q": "Denver"})

    assert first.status_code == status.HTTP_200_OK
    assert second.status_code == status.HTTP_200_OK
    assert call_count == 1
    assert first.json() == {
        "results": [
            {
                "label": "Denver, CO, United States",
                "lat": 39.738453,
                "lon": -104.984853,
                "timezone": "America/Denver",
            },
        ],
    }


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_geocode_endpoint_handles_timeout_and_upstream_error_without_leaking_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Timeouts map to 504, upstream failures map to 502, and API keys never appear in errors."""

    def _raise_timeout(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        """Simulate a TomTom read timeout for the geocode request."""
        req = httpx.Request("GET", f"{url}?key={params['key']}")
        raise httpx.ReadTimeout("timed out", request=req)

    monkeypatch.setattr(httpx.Client, "get", _raise_timeout)
    client = APIClient()
    timeout_res = client.get("/api/geocode", {"q": "Denver"})

    assert timeout_res.status_code == status.HTTP_504_GATEWAY_TIMEOUT
    assert timeout_res.json()["error"]["code"] == "geocode_unavailable"
    assert "secret-test-tomtom-key" not in timeout_res.content.decode("utf-8")

    def _return_500(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        """Simulate TomTom answering with HTTP 500."""
        req = httpx.Request("GET", f"{url}?key={params['key']}")
        return httpx.Response(status_code=500, request=req)

    monkeypatch.setattr(httpx.Client, "get", _return_500)
    error_res = client.get("/api/geocode", {"q": "Chicago"})

    assert error_res.status_code == status.HTTP_502_BAD_GATEWAY
    assert error_res.json()["error"]["code"] == "geocode_unavailable"
    assert "secret-test-tomtom-key" not in error_res.content.decode("utf-8")


def test_exception_handler_maps_upstream_errors_to_502_and_504() -> None:
    """Domain upstream errors map deterministically to 502/504 JSON envelopes."""
    bad_gateway = api_exception_handler(UpstreamServiceError("Unexpected units."), {})
    gateway_timeout = api_exception_handler(UpstreamTimeoutError("Open-Meteo timed out."), {})

    assert bad_gateway is not None
    assert bad_gateway.status_code == status.HTTP_502_BAD_GATEWAY
    assert bad_gateway.data == {
        "error": {
            "code": "upstream_error",
            "message": "Unexpected units.",
            "details": None,
        },
    }

    assert gateway_timeout is not None
    assert gateway_timeout.status_code == status.HTTP_504_GATEWAY_TIMEOUT
    assert gateway_timeout.data == {
        "error": {
            "code": "upstream_timeout",
            "message": "Open-Meteo timed out.",
            "details": None,
        },
    }


def _mock_open_meteo_payload(base_ts: int, count: int) -> object:
    """Build valid calm Open-Meteo response JSON matching requested coordinate count."""
    hours = 72
    times = [base_ts + idx * 3600 for idx in range(hours)]
    units = {
        "time": "unixtime",
        "wind_speed_10m": "mp/h",
        "wind_gusts_10m": "mp/h",
        "rain": "inch",
        "showers": "inch",
        "snowfall": "inch",
    }
    item = {
        "hourly_units": units,
        "hourly": {
            "time": times,
            "wind_speed_10m": [10.0 for _ in range(hours)],
            "wind_gusts_10m": [14.0 for _ in range(hours)],
            "rain": [0.0 for _ in range(hours)],
            "showers": [0.0 for _ in range(hours)],
            "snowfall": [0.0 for _ in range(hours)],
        },
    }
    return item if count == 1 else [item for _ in range(count)]


def _mock_tomtom_three_routes() -> dict[str, object]:
    """Build 3 distinct mock TomTom corridors between LA and Denver."""
    north = [
        {"latitude": 34.05, "longitude": -118.24},
        {"latitude": 36.20, "longitude": -115.10},
        {"latitude": 38.60, "longitude": -110.80},
        {"latitude": 39.74, "longitude": -104.99},
    ]
    mid = [
        {"latitude": 34.05, "longitude": -118.24},
        {"latitude": 35.10, "longitude": -114.20},
        {"latitude": 36.80, "longitude": -109.10},
        {"latitude": 39.74, "longitude": -104.99},
    ]
    south = [
        {"latitude": 34.05, "longitude": -118.24},
        {"latitude": 34.10, "longitude": -113.50},
        {"latitude": 35.20, "longitude": -107.60},
        {"latitude": 39.74, "longitude": -104.99},
    ]
    return {
        "routes": [
            {
                "summary": {"lengthInMeters": 1_630_000, "travelTimeInSeconds": 54_000},
                "legs": [{"points": north}],
                "guidance": {
                    "instructions": [
                        {
                            "pointIndex": 0,
                            "routeOffsetInMeters": 0,
                            "travelTimeInSeconds": 0,
                            "roadNumbers": ["I-15 N"],
                        },
                        {
                            "pointIndex": 2,
                            "routeOffsetInMeters": 900_000,
                            "travelTimeInSeconds": 30_000,
                            "roadNumbers": ["I-70 E"],
                        },
                    ],
                },
            },
            {
                "summary": {"lengthInMeters": 1_710_000, "travelTimeInSeconds": 57_000},
                "legs": [{"points": mid}],
                "guidance": {"instructions": []},
            },
            {
                "summary": {"lengthInMeters": 1_800_000, "travelTimeInSeconds": 60_000},
                "legs": [{"points": south}],
                "guidance": {"instructions": []},
            },
        ],
    }


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_analyze_endpoint_end_to_end_cache_and_demo_storm_isolation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /api/routes/analyze?debug=1 orchestrates routes, weather, heatmap, and caching."""
    depart_la = (datetime.now(tz=ZoneInfo("America/Los_Angeles")) + timedelta(hours=2)).replace(
        minute=0,
        second=0,
        microsecond=0,
    )
    base_ts = int(depart_la.astimezone(UTC).replace(minute=0, second=0, microsecond=0).timestamp())

    def _fake_get(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        """Route TomTom calls to three mock routes and Open-Meteo calls to calm weather."""
        if "tomtom.com" in url:
            return httpx.Response(200, json=_mock_tomtom_three_routes())
        coord_count = len(params["latitude"].split(","))
        return httpx.Response(200, json=_mock_open_meteo_payload(base_ts, coord_count))

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    client = APIClient()
    base_payload = {
        **_valid_analyze_payload(),
        "departure_local": depart_la.strftime("%Y-%m-%dT%H:%M"),
        "interval_miles": 50,
    }

    first = client.post("/api/routes/analyze?debug=1", base_payload, format="json")
    assert first.status_code == status.HTTP_200_OK
    body = first.json()
    assert body["meta"]["origin_tz"] == "America/Los_Angeles"
    assert body["meta"]["destination_tz"] == "America/Denver"
    assert body["meta"]["routes_requested"] == 3
    assert body["meta"]["routes_found"] == 3
    assert body["heatmap"]["status"] == "ok"
    assert body["heatmap"]["hours"] == 49
    assert len(body["heatmap"]["points"]) > 0
    assert body["debug"]["route_cache_hit"] is False
    assert body["debug"]["open_meteo_locations"] > 0
    analysis_id = body["meta"]["analysis_id"]
    assert isinstance(analysis_id, str)
    assert load_analysis_facts(analysis_id).trip["why_route_1_won"]

    second = client.post(
        "/api/routes/analyze?debug=1",
        {**base_payload, "interval_miles": 25},
        format="json",
    )
    assert second.status_code == status.HTTP_200_OK
    assert second.json()["debug"]["route_cache_hit"] is True

    storm_res = client.post(
        "/api/routes/analyze?debug=1",
        {**base_payload, "demo_storm_mode": True},
        format="json",
    )
    assert storm_res.status_code == status.HTTP_200_OK
    storm_body = storm_res.json()
    max_storm_wind = max(
        cp["weather"]["wind_mph"]
        for route in storm_body["routes"]
        for cp in route["checkpoints"]
        if cp["weather"] is not None
    )
    assert max_storm_wind > 35.0

    calm_again = client.post("/api/routes/analyze", base_payload, format="json")
    assert calm_again.status_code == status.HTTP_200_OK
    max_calm_wind = max(
        cp["weather"]["wind_mph"]
        for route in calm_again.json()["routes"]
        for cp in route["checkpoints"]
        if cp["weather"] is not None
    )
    assert max_calm_wind <= 15.0


def test_analyze_endpoint_rejects_past_departure_and_dst_gap() -> None:
    """Expired departures and DST spring-forward gaps return 400 invalid_departure."""
    client = APIClient()
    past_la = (datetime.now(tz=ZoneInfo("America/Los_Angeles")) - timedelta(hours=1)).strftime(
        "%Y-%m-%dT%H:%M",
    )
    past_res = client.post(
        "/api/routes/analyze",
        {**_valid_analyze_payload(), "departure_local": past_la},
        format="json",
    )
    assert past_res.status_code == status.HTTP_400_BAD_REQUEST
    assert past_res.json()["error"]["code"] == "invalid_departure"

    dst_res = client.post(
        "/api/routes/analyze",
        {**_valid_analyze_payload(), "departure_local": "2027-03-14T02:30"},
        format="json",
    )
    assert dst_res.status_code == status.HTTP_400_BAD_REQUEST
    assert dst_res.json()["error"]["code"] == "invalid_departure"
