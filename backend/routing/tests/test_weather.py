"""Tests for Open-Meteo client, unit checks, stale fallback, quota, and storm isolation."""

from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import httpx
import pytest
from django.core.cache import cache
from django.test import override_settings

from routing.api.exceptions import UpstreamRateLimitError, UpstreamServiceError
from routing.services.weather import (
    _CachedCellEntry,
    _cell_cache_key,
    apply_demo_storm_overlay,
    extract_weather_at_eta,
    fetch_weather_cells,
    reset_weather_quota_window,
)
from routing.types import HourlyCellForecast, LatLon


@pytest.fixture(autouse=True)
def _clean_weather_state() -> None:
    """Clear Django cache and reset rolling Open-Meteo quota before every test."""
    cache.clear()
    reset_weather_quota_window()


def _make_open_meteo_item(
    base_ts: int,
    *,
    hours: int = 72,
    wind: float = 12.0,
    gusts: float = 18.0,
    rain: float = 0.0,
    showers: float = 0.0,
    snow: float = 0.0,
    unit_overrides: dict[str, str] | None = None,
) -> dict[str, object]:
    """Build one Open-Meteo forecast JSON item with configurable units and values."""
    units = {
        "time": "unixtime",
        "wind_speed_10m": "mp/h",
        "wind_gusts_10m": "mp/h",
        "rain": "inch",
        "showers": "inch",
        "snowfall": "inch",
    }
    if unit_overrides:
        units.update(unit_overrides)

    times = [base_ts + idx * 3600 for idx in range(hours)]
    return {
        "hourly_units": units,
        "hourly": {
            "time": times,
            "wind_speed_10m": [wind + (idx % 3) for idx in range(hours)],
            "wind_gusts_10m": [gusts + (idx % 3) for idx in range(hours)],
            "rain": [rain for _ in range(hours)],
            "showers": [showers for _ in range(hours)],
            "snowfall": [snow for _ in range(hours)],
        },
    }


def test_single_coord_dict_and_multi_coord_list_sum_rain_and_showers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """1-coord dict and N-coord list responses parse identically and sum rain + showers."""
    base_ts = int(datetime(2026, 12, 9, 12, 0, tzinfo=UTC).timestamp())
    calls: list[int] = []

    def _fake_get(
        _self: httpx.Client,
        _url: str,
        *,
        params: dict[str, str],
    ) -> httpx.Response:
        """Record each batch size and return Open-Meteo data for every coordinate."""
        coords = params["latitude"].split(",")
        calls.append(len(coords))
        if len(coords) == 1:
            return httpx.Response(
                200,
                json=_make_open_meteo_item(base_ts, rain=0.18, showers=0.12),
            )
        return httpx.Response(
            200,
            json=[
                _make_open_meteo_item(base_ts, wind=20.0, rain=0.10, showers=0.05) for _ in coords
            ],
        )

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    single = fetch_weather_cells(checkpoint_cells=[(34.04, -118.24)])
    assert calls == [1]
    cell = (34.0, -118.2)
    assert single.forecasts_by_cell[cell].rain_in_hr[0] == pytest.approx(0.30)

    multi = fetch_weather_cells(
        checkpoint_cells=[(35.0, -117.0), (36.0, -116.0)],
        heatmap_cells=[(35.01, -117.02)],
    )
    assert calls == [1, 2]
    assert multi.open_meteo_locations == 2
    assert multi.forecasts_by_cell[(35.0, -117.0)].rain_in_hr[0] == pytest.approx(0.15)


def test_unit_contract_mismatch_fails_loudly_even_with_stale_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Invalid hourly_units raises UpstreamServiceError and never falls back to stale cache."""
    base_ts = int(datetime(2026, 12, 9, 12, 0, tzinfo=UTC).timestamp())
    cell = (34.1, -118.2)
    stale_forecast = HourlyCellForecast(
        lat_cell=cell[0],
        lon_cell=cell[1],
        stale=False,
        times_unix=(base_ts,),
        wind_mph=(10.0,),
        wind_gusts_mph=(15.0,),
        rain_in_hr=(0.0,),
        snow_in_hr=(0.0,),
    )
    cache.set(
        _cell_cache_key(cell),
        _CachedCellEntry(fetched_at_unix=time.time() - 5_000.0, forecast=stale_forecast),
        timeout=21_600,
    )

    def _bad_units_get(
        _self: httpx.Client,
        _url: str,
        *,
        params: dict[str, str],
    ) -> httpx.Response:
        """Return a payload whose units are not the ones requested."""
        assert "wind_speed_unit" in params
        return httpx.Response(
            200,
            json=_make_open_meteo_item(base_ts, unit_overrides={"wind_speed_10m": "km/h"}),
        )

    monkeypatch.setattr(httpx.Client, "get", _bad_units_get)
    with pytest.raises(UpstreamServiceError, match="Unexpected unit"):
        fetch_weather_cells(checkpoint_cells=[cell])


def test_extract_weather_at_eta_hour_alignment_and_dynamic_horizon() -> None:
    """Wind uses nearest UTC hour, precip uses ceiling hour, and out-of-horizon returns None."""
    t14 = datetime(2026, 12, 9, 14, 0, tzinfo=UTC)
    t15 = datetime(2026, 12, 9, 15, 0, tzinfo=UTC)
    forecast = HourlyCellForecast(
        lat_cell=39.7,
        lon_cell=-105.0,
        stale=False,
        times_unix=(int(t14.timestamp()), int(t15.timestamp())),
        wind_mph=(15.0, 42.0),
        wind_gusts_mph=(22.0, 55.0),
        rain_in_hr=(0.05, 0.35),
        snow_in_hr=(0.0, 1.2),
    )

    at_14_20 = extract_weather_at_eta(forecast, datetime(2026, 12, 9, 14, 20, tzinfo=UTC))
    assert at_14_20 is not None
    assert at_14_20.wind_mph == pytest.approx(15.0)
    assert at_14_20.rain_in_hr == pytest.approx(0.35)
    assert at_14_20.snow_in_hr == pytest.approx(1.2)

    at_14_00 = extract_weather_at_eta(forecast, t14)
    assert at_14_00 is not None
    assert at_14_00.wind_mph == pytest.approx(15.0)
    assert at_14_00.rain_in_hr == pytest.approx(0.05)

    out_of_horizon = extract_weather_at_eta(forecast, t15 + timedelta(minutes=1))
    assert out_of_horizon is None


def test_cache_fresh_hit_and_stale_fallback_on_429(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fresh cache avoids HTTP; aged cache falls back on 429; cold cache raises 429 error."""
    base_ts = int(datetime(2026, 12, 9, 12, 0, tzinfo=UTC).timestamp())
    calls = 0

    def _ok_get(_self: httpx.Client, _url: str, *, params: dict[str, str]) -> httpx.Response:
        """Count calls and return one good forecast with 18 mph wind."""
        nonlocal calls
        calls += 1
        assert "latitude" in params
        return httpx.Response(200, json=_make_open_meteo_item(base_ts, wind=18.0))

    monkeypatch.setattr(httpx.Client, "get", _ok_get)
    first = fetch_weather_cells(checkpoint_cells=[(34.0, -118.2)])
    second = fetch_weather_cells(checkpoint_cells=[(34.04, -118.22)])
    assert calls == 1
    assert first.open_meteo_locations == 1
    assert second.open_meteo_locations == 0
    assert second.cache_hits == 1
    assert second.forecasts_by_cell[(34.0, -118.2)].stale is False

    cell = (34.0, -118.2)
    old_entry = _CachedCellEntry(
        fetched_at_unix=time.time() - 3_600.0,
        forecast=first.forecasts_by_cell[cell],
    )
    cache.set(_cell_cache_key(cell), old_entry, timeout=21_600)

    def _rate_limited(_self: httpx.Client, _url: str, *, params: dict[str, str]) -> httpx.Response:
        """Simulate Open-Meteo rate limiting with HTTP 429."""
        assert "latitude" in params
        return httpx.Response(429)

    monkeypatch.setattr(httpx.Client, "get", _rate_limited)
    stale_res = fetch_weather_cells(checkpoint_cells=[cell])
    assert stale_res.stale_cells_served == 1
    assert stale_res.forecasts_by_cell[cell].stale is True

    cache.clear()
    with pytest.raises(UpstreamRateLimitError):
        fetch_weather_cells(checkpoint_cells=[cell])


@override_settings(OPEN_METEO_MAX_LOCATIONS_PER_MIN=2)
def test_rolling_quota_guard_prioritizes_checkpoints_and_marks_heatmap_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When budget is tight, checkpoints fetch first and denied heatmap cells mark unavailable."""
    base_ts = int(datetime(2026, 12, 9, 12, 0, tzinfo=UTC).timestamp())
    dispatched_lats: list[str] = []

    def _fake_get(_self: httpx.Client, _url: str, *, params: dict[str, str]) -> httpx.Response:
        """Record requested latitudes and return one forecast per coordinate."""
        dispatched_lats.extend(params["latitude"].split(","))
        items = [_make_open_meteo_item(base_ts) for _ in params["latitude"].split(",")]
        return httpx.Response(200, json=items[0] if len(items) == 1 else items)

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    outcome = fetch_weather_cells(
        checkpoint_cells=[(34.0, -118.0), (35.0, -117.0)],
        heatmap_cells=[(36.0, -116.0), (37.0, -115.0)],
    )
    assert dispatched_lats == ["34.0", "35.0"]
    assert outcome.open_meteo_locations == 2
    assert outcome.heatmap_quota_skipped is True
    assert (34.0, -118.0) in outcome.forecasts_by_cell
    assert (36.0, -116.0) not in outcome.forecasts_by_cell


def test_demo_storm_overlay_never_pollutes_cached_forecasts() -> None:
    """Enabling Demo Storm Mode creates new forecast objects without altering Django cache."""
    base_dt = datetime(2026, 12, 9, 12, 0, tzinfo=UTC)
    base_ts = int(base_dt.timestamp())

    with patch.object(
        httpx.Client,
        "get",
        return_value=httpx.Response(
            200,
            json=[
                _make_open_meteo_item(base_ts, wind=8.0, gusts=12.0, rain=0.0),
                _make_open_meteo_item(base_ts, wind=8.0, gusts=12.0, rain=0.0),
            ],
        ),
    ):
        real_outcome = fetch_weather_cells(checkpoint_cells=[(35.0, -112.0), (37.0, -108.0)])

    storm_forecasts = apply_demo_storm_overlay(
        real_outcome.forecasts_by_cell,
        route_polylines=[
            [LatLon(34.0, -118.0), LatLon(37.0, -108.0), LatLon(39.7, -105.0)],
            [LatLon(34.0, -118.0), LatLon(35.0, -112.0), LatLon(39.7, -105.0)],
        ],
        departure_utc=base_dt,
        primary_driving_sec=50_000,
    )
    assert max(storm_forecasts[(37.0, -108.0)].wind_mph) > 40.0

    reread = fetch_weather_cells(checkpoint_cells=[(35.0, -112.0), (37.0, -108.0)])
    assert reread.open_meteo_locations == 0
    assert max(reread.forecasts_by_cell[(37.0, -108.0)].wind_mph) < 15.0
