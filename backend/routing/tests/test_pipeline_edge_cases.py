"""QA edge cases for the analyze pipeline with TomTom and Open-Meteo mocked at the HTTP boundary."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APIClient

from routing.services.weather import reset_weather_quota_window

type Responder = Callable[[str, dict[str, str]], httpx.Response]

UNITS = {
    "time": "unixtime",
    "wind_speed_10m": "mp/h",
    "wind_gusts_10m": "mp/h",
    "rain": "inch",
    "showers": "inch",
    "snowfall": "inch",
}


@pytest.fixture(autouse=True)
def _clean_state() -> None:
    """Every test starts with an empty cache and a fresh weather quota window."""
    cache.clear()
    reset_weather_quota_window()


def _departure() -> tuple[str, int]:
    """Origin-local departure two hours from now and its floored UTC hour (unix seconds)."""
    local = (datetime.now(tz=ZoneInfo("America/Los_Angeles")) + timedelta(hours=2)).replace(
        minute=0,
        second=0,
        microsecond=0,
    )
    return local.strftime("%Y-%m-%dT%H:%M"), int(local.astimezone(UTC).timestamp())


def _weather(base_ts: int, count: int, *, wind: float = 10.0, hours: int = 72) -> object:
    """Calm (or windy) Open-Meteo JSON for `count` coordinates."""
    item = {
        "hourly_units": UNITS,
        "hourly": {
            "time": [base_ts + idx * 3600 for idx in range(hours)],
            "wind_speed_10m": [wind] * hours,
            "wind_gusts_10m": [wind + 5.0] * hours,
            "rain": [0.0] * hours,
            "showers": [0.0] * hours,
            "snowfall": [0.0] * hours,
        },
    }
    return item if count == 1 else [item] * count


def _route(points: list[tuple[float, float]], length_m: float, travel_sec: float) -> object:
    """One TomTom route entry."""
    return {
        "summary": {"lengthInMeters": length_m, "travelTimeInSeconds": travel_sec},
        "legs": [{"points": [{"latitude": lat, "longitude": lon} for lat, lon in points]}],
        "guidance": {"instructions": []},
    }


def _install(monkeypatch: pytest.MonkeyPatch, tomtom: Responder, meteo: Responder) -> list[str]:
    """Route mocked httpx GETs to the TomTom or Open-Meteo responder; returns the URL log."""
    calls: list[str] = []

    def _fake_get(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        """Record each URL and send it to the TomTom or Open-Meteo responder."""
        calls.append(url)
        return tomtom(url, params) if "tomtom.com" in url else meteo(url, params)

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    return calls


def _calm_meteo(base_ts: int, **kwargs: float) -> Responder:
    """Return a responder that serves the same weather for every requested coordinate."""
    return lambda _url, params: httpx.Response(
        200,
        json=_weather(base_ts, len(params["latitude"].split(",")), **kwargs),  # type: ignore[arg-type]
    )


def _post(departure_local: str, **overrides: object) -> httpx.Response:
    """POST a short LA to Pasadena analyze request, with optional field overrides."""
    payload: dict[str, object] = {
        "origin": {"lat": 34.0522, "lon": -118.2437, "label": "Los Angeles, CA"},
        "destination": {"lat": 34.1478, "lon": -118.1445, "label": "Pasadena, CA"},
        "departure_local": departure_local,
        "load_weight_lb": 20000,
        "interval_miles": 25,
        **overrides,
    }
    return APIClient().post("/api/routes/analyze", payload, format="json")  # type: ignore[return-value]


SHORT_HOP = [(34.0522, -118.2437), (34.10, -118.19), (34.1478, -118.1445)]


@override_settings(TOMTOM_API_KEY="test-key")
def test_short_trip_below_interval_has_origin_and_destination_only(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """An 11-mile hop with a 25-mile interval keeps just two checkpoints and no detour calls."""
    departure_local, base_ts = _departure()
    calls = _install(
        monkeypatch,
        lambda _u, _p: httpx.Response(200, json={"routes": [_route(SHORT_HOP, 17_700, 1_500)]}),
        _calm_meteo(base_ts),
    )
    response = _post(departure_local)
    assert response.status_code == status.HTTP_200_OK
    body = response.json()
    route = body["routes"][0]
    assert [cp["mile_marker"] for cp in route["checkpoints"]] == [0.0, route["distance_miles"]]
    assert sum(cp["segment_miles"] for cp in route["checkpoints"]) == pytest.approx(
        route["distance_miles"],
        abs=0.02,
    )
    assert body["meta"]["routes_found"] == 1
    assert body["meta"]["route_notice"].startswith("Only 1 distinct")
    assert (
        body["meta"]["recommendation_reason"]
        == "Only viable truck corridor returned for this trip."
    )
    assert sum("tomtom.com" in url for url in calls) == 1  # < 30 mi: no detour probes


@override_settings(TOMTOM_API_KEY="test-key")
def test_identical_origin_and_destination_is_rejected_before_routing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Endpoints under a mile apart are a 400 same_location, with no upstream calls spent."""
    departure_local, base_ts = _departure()
    calls = _install(
        monkeypatch,
        lambda _u, _p: httpx.Response(200, json={"routes": []}),
        _calm_meteo(base_ts),
    )
    response = _post(
        departure_local,
        destination={"lat": 34.0530, "lon": -118.2440, "label": "Los Angeles, CA, United States"},
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.json()["error"]["code"] == "same_location"
    assert calls == []


@override_settings(TOMTOM_API_KEY="test-key")
def test_unusable_provider_geometry_is_no_route_found(monkeypatch: pytest.MonkeyPatch) -> None:
    """A zero-length route from the provider becomes a no_route_found JSON error, never a 500."""
    departure_local, base_ts = _departure()
    zero = _route([(34.0522, -118.2437), (34.0522, -118.2437)], 0, 0)
    _install(
        monkeypatch,
        lambda _u, _p: httpx.Response(200, json={"routes": [zero]}),
        _calm_meteo(base_ts),
    )
    response = _post(departure_local)
    assert response.status_code == status.HTTP_502_BAD_GATEWAY
    assert response.json()["error"]["code"] == "no_route_found"


@override_settings(TOMTOM_API_KEY="test-key")
def test_unroutable_trip_reports_no_viable_route(monkeypatch: pytest.MonkeyPatch) -> None:
    """TomTom 400 (e.g. ocean or island destination) maps to a readable upstream error."""
    departure_local, base_ts = _departure()
    _install(
        monkeypatch,
        lambda _u, _p: httpx.Response(400, json={"error": {"description": "no route"}}),
        _calm_meteo(base_ts),
    )
    response = _post(
        departure_local,
        destination={"lat": 21.3069, "lon": -157.8583, "label": "Honolulu, HI"},
    )
    assert response.status_code == status.HTTP_502_BAD_GATEWAY
    assert response.json()["error"]["code"] == "no_route_found"
    assert "No viable truck-legal route" in response.json()["error"]["message"]


@override_settings(TOMTOM_API_KEY="test-key")
def test_total_weather_outage_without_cache_is_a_clean_504(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Open-Meteo timing out with nothing cached for any checkpoint returns a JSON 504.

    Current behaviour by design (weather.fetch_weather_cells): with zero checkpoint coverage the
    request fails so the user retries, rather than ranking routes on no weather at all.
    """
    departure_local, _base_ts = _departure()

    def _timeout(_url: str, _params: dict[str, str]) -> httpx.Response:
        """Simulate Open-Meteo timing out."""
        raise httpx.ReadTimeout("weather down")

    _install(
        monkeypatch,
        lambda _u, _p: httpx.Response(200, json={"routes": [_route(SHORT_HOP, 17_700, 1_500)]}),
        _timeout,
    )
    response = _post(departure_local)
    assert response.status_code == status.HTTP_504_GATEWAY_TIMEOUT
    assert response.json()["error"]["code"] == "weather_unavailable"


@override_settings(TOMTOM_API_KEY="test-key")
def test_forecast_horizon_shorter_than_trip_marks_tail_unforecasted(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A 30h drive with only 12h of forecast leaves late checkpoints without a risk level."""
    departure_local, base_ts = _departure()
    long_haul = [(34.05, -118.24), (36.0, -100.0), (40.71, -74.0)]
    _install(
        monkeypatch,
        lambda _u, _p: httpx.Response(
            200, json={"routes": [_route(long_haul, 4_500_000, 108_000)]}
        ),
        _calm_meteo(base_ts, hours=12),
    )
    response = _post(
        departure_local,
        destination={"lat": 40.7128, "lon": -74.0060, "label": "New York, NY"},
        interval_miles=50,
    )
    body = response.json()
    assert response.status_code == status.HTTP_200_OK, body
    checkpoints = body["routes"][0]["checkpoints"]
    assert checkpoints[0]["forecast_available"] is True
    assert checkpoints[-1]["forecast_available"] is False
    coverage = body["routes"][0]["metrics"]["forecast_coverage_pct"]
    assert 0.0 < coverage < 100.0


@override_settings(TOMTOM_API_KEY="test-key")
def test_hos_breaks_extend_long_haul_arrival(monkeypatch: pytest.MonkeyPatch) -> None:
    """With HOS on, a 30h drive arrives later than its raw driving time."""
    departure_local, base_ts = _departure()
    long_haul = [(34.05, -118.24), (36.0, -100.0), (40.71, -74.0)]
    _install(
        monkeypatch,
        lambda _u, _p: httpx.Response(
            200, json={"routes": [_route(long_haul, 4_500_000, 108_000)]}
        ),
        _calm_meteo(base_ts),
    )
    dest = {"lat": 40.7128, "lon": -74.0060, "label": "New York, NY"}
    plain = _post(departure_local, destination=dest).json()
    with_hos = _post(departure_local, destination=dest, apply_hos_breaks=True).json()
    assert plain["routes"][0]["travel_time_sec"] == 108_000
    # 30h driving: two completed 11h shifts (2 x 10h30m) + one 30-minute break in the third shift.
    assert with_hos["routes"][0]["travel_time_sec"] == 108_000 + 2 * 37_800 + 1_800
    assert with_hos["meta"]["hos_applied"] is True
