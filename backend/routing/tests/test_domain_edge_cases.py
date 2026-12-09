"""QA edge cases for domain services: ranking ties, weather parsing, ETA alignment, sampling."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from routing.api.exceptions import UpstreamServiceError
from routing.services import weather
from routing.services.geospatial import (
    compute_route_travel_time_sec,
    sample_route_checkpoints,
    simplify_polyline_rdp,
)
from routing.services.risk_engine import (
    build_recommendation_reason,
    classify_weather_reading,
    is_delay_recommended,
    rank_routes,
)
from routing.types import (
    HourlyCellForecast,
    LatLon,
    RiskTier,
    RouteMetrics,
    UnrankedRoute,
    WeatherReading,
)

DEPART = datetime(2026, 12, 8, 16, 0, tzinfo=UTC)
UNITS = {
    "time": "unixtime",
    "wind_speed_10m": "mp/h",
    "wind_gusts_10m": "mp/h",
    "rain": "inch",
    "showers": "inch",
    "snowfall": "inch",
}


def _metrics(
    *, severe: float = 0.0, avg: float | None = 1.0, coverage: float = 100.0
) -> RouteMetrics:
    """Build route metrics with only the fields these ranking tests vary."""
    return RouteMetrics(
        no_travel_miles=0.0,
        severe_miles=severe,
        high_miles=0.0,
        moderate_miles=0.0,
        low_miles=100.0,
        avg_risk=avg,
        forecast_coverage_pct=coverage,
    )


def _route(route_id: str, travel_sec: int, metrics: RouteMetrics) -> UnrankedRoute:
    """Build an unranked two-point route with the given id, travel time and metrics."""
    return UnrankedRoute(
        route_id=route_id,
        is_detour_fallback=False,
        label=f"Route {route_id[-1].upper()} (via I-40)",
        distance_miles=100.0,
        travel_time_sec=travel_sec,
        arrival_utc=DEPART + timedelta(seconds=travel_sec),
        coordinates_lon_lat=((0.0, 0.0), (1.0, 1.0)),
        metrics=metrics,
        checkpoints=(),
    )


def test_full_tie_breaks_on_travel_time_then_route_id() -> None:
    """Identical weather risk ranks the faster route first; identical time falls back to id."""
    ranked = rank_routes(
        [
            _route("route-c", 3600, _metrics()),
            _route("route-b", 3000, _metrics()),
            _route("route-a", 3600, _metrics()),
        ],
    )
    assert [r.route_id for r in ranked] == ["route-b", "route-a", "route-c"]
    assert (
        build_recommendation_reason(ranked) == "Tied on weather risk; 10 min faster than Route A."
    )
    exact_tie = rank_routes(
        [_route("route-b", 3600, _metrics()), _route("route-a", 3600, _metrics())]
    )
    assert (
        build_recommendation_reason(exact_tie)
        == "Tied on weather risk and travel time with Route B."
    )


def test_unforecasted_route_never_beats_a_forecast_covered_one() -> None:
    """avg_risk None sorts after any real average, and the reason says why."""
    ranked = rank_routes(
        [
            _route("route-a", 1000, _metrics(avg=None, coverage=0.0)),
            _route("route-b", 9000, _metrics(avg=3.9)),
        ],
    )
    assert ranked[0].route_id == "route-b"
    assert "forecast coverage" in build_recommendation_reason(ranked)


def test_delay_and_reason_handle_empty_route_lists() -> None:
    """Empty candidate lists never raise."""
    assert rank_routes([]) == ()
    assert is_delay_recommended(()) is False
    assert build_recommendation_reason(()) == "No viable truck routes found."


def test_severe_rounding_noise_does_not_flip_the_ranking() -> None:
    """Sub-0.005 mile differences are treated as ties (rounded to 2 dp)."""
    ranked = rank_routes(
        [
            _route("route-a", 5000, _metrics(severe=10.001)),
            _route("route-b", 4000, _metrics(severe=10.004)),
        ],
    )
    assert ranked[0].route_id == "route-b"


@pytest.mark.parametrize(
    ("reading", "expected"),
    [
        pytest.param(WeatherReading(0.0, 0.0, 0.0, 0.0), RiskTier.LOW, id="dead-calm"),
        pytest.param(WeatherReading(34.99, 80.0, 0.0, 0.0), RiskTier.MODERATE, id="gusts-ignored"),
        pytest.param(WeatherReading(10.0, 12.0, 0.25, 1.0), RiskTier.HIGH, id="rain-and-snow-tie"),
        pytest.param(WeatherReading(60.0, 70.0, 2.0, 4.0), RiskTier.NO_TRAVEL, id="everything"),
    ],
)
def test_classify_weather_reading_edges(reading: WeatherReading, expected: RiskTier) -> None:
    """Multi-hazard max resolution at boundaries; gusts are informational only."""
    tier, reason = classify_weather_reading(reading, load_weight_lb=10_000)
    assert tier == expected
    assert reason


def _cell_payload(wind: list[object], rain: list[object]) -> dict[str, object]:
    """Build an Open-Meteo cell payload from per-hour wind and rain lists."""
    hours = len(wind)
    return {
        "hourly_units": UNITS,
        "hourly": {
            "time": [1_765_209_600 + idx * 3600 for idx in range(hours)],
            "wind_speed_10m": wind,
            "wind_gusts_10m": [None] * hours,
            "rain": rain,
            "showers": [0.0] * hours,
            "snowfall": [0.0] * hours,
        },
    }


def test_weather_parser_skips_only_the_corrupt_hour() -> None:
    """One NaN hour among valid ones is dropped; the rest of the series survives."""
    forecast = weather._parse_single_cell_payload(
        (34.0, -118.0),
        _cell_payload([12.0, float("nan"), 20.0], [0.0, 0.1, -0.2]),
    )
    assert forecast.times_unix == (1_765_209_600,)
    assert forecast.wind_mph == (12.0,)


def test_weather_parser_drops_null_hours_and_falls_back_gusts_to_wind() -> None:
    """Null readings skip the hour; missing gusts reuse sustained wind instead of zero."""
    forecast = weather._parse_single_cell_payload(
        (34.0, -118.0),
        _cell_payload([12.0, None, 20.0], [0.0, 0.1, 0.2]),
    )
    assert forecast.times_unix == (1_765_209_600, 1_765_209_600 + 7200)
    assert forecast.wind_gusts_mph == (12.0, 20.0)


@pytest.mark.parametrize(
    ("wind", "rain"),
    [
        pytest.param([float("nan")], [0.0], id="nan-wind"),
        pytest.param([float("inf")], [0.0], id="inf-wind"),
        pytest.param([-5.0], [0.0], id="negative-wind"),
        pytest.param([10.0], [-0.3], id="negative-rain"),
    ],
)
def test_weather_parser_rejects_non_physical_values(wind: list[object], rain: list[object]) -> None:
    """NaN, infinite or negative readings are dropped, never silently scored as calm Low risk."""
    with pytest.raises(UpstreamServiceError):
        weather._parse_single_cell_payload((34.0, -118.0), _cell_payload(wind, rain))


def _forecast(hours: int) -> HourlyCellForecast:
    """Build an hourly cell forecast starting at departure, with wind rising 1 mph per hour."""
    base = int(DEPART.timestamp())
    return HourlyCellForecast(
        lat_cell=34.0,
        lon_cell=-118.0,
        stale=False,
        times_unix=tuple(base + idx * 3600 for idx in range(hours)),
        wind_mph=tuple(float(idx) for idx in range(hours)),
        wind_gusts_mph=tuple(float(idx) for idx in range(hours)),
        rain_in_hr=tuple(idx / 100 for idx in range(hours)),
        snow_in_hr=(0.0,) * hours,
    )


@pytest.mark.parametrize(
    ("offset_min", "wind_hour", "precip_hour"),
    [
        pytest.param(0, 0, 0, id="on-the-hour"),
        pytest.param(29, 0, 1, id="before-half"),
        pytest.param(30, 1, 1, id="exact-half-rounds-up"),
        pytest.param(61, 1, 2, id="just-past"),
    ],
)
def test_eta_alignment_nearest_wind_and_ceiling_precip(
    offset_min: int,
    wind_hour: int,
    precip_hour: int,
) -> None:
    """Wind uses the nearest hour; precipitation uses the ceiling (preceding-hour sum) hour."""
    reading = weather.extract_weather_at_eta(_forecast(6), DEPART + timedelta(minutes=offset_min))
    assert reading is not None
    assert reading.wind_mph == float(wind_hour)
    assert reading.rain_in_hr == precip_hour / 100


def test_eta_at_last_hour_edge_needs_a_ceiling_hour() -> None:
    """An ETA after the last forecast hour (ceiling out of range) is unforecasted, not clamped."""
    forecast = _forecast(3)
    assert weather.extract_weather_at_eta(forecast, DEPART + timedelta(hours=2)) is not None
    assert weather.extract_weather_at_eta(forecast, DEPART + timedelta(hours=2, minutes=1)) is None
    assert weather.extract_weather_at_eta(forecast, DEPART - timedelta(minutes=31)) is None


def test_final_interval_within_half_mile_merges_into_destination() -> None:
    """A 50.3 mi route at 25 mi spacing gives 0 / 25 / 50.3, not a 0.3 mi sliver checkpoint."""
    cps = sample_route_checkpoints(
        (LatLon(34.0, -118.0), LatLon(34.7, -118.0)),
        total_distance_miles=50.3,
        total_travel_time_sec=3600,
        interval_miles=25,
        departure_utc=DEPART,
    )
    assert [round(cp.mile_marker, 1) for cp in cps] == [0.0, 25.0, 50.3]
    assert sum(cp.segment_miles for cp in cps) == pytest.approx(50.3)


def test_degenerate_polylines_do_not_crash() -> None:
    """A single vertex or a zero-length route still yields a sane origin checkpoint."""
    single = sample_route_checkpoints(
        (LatLon(34.0, -118.0),),
        total_distance_miles=0.0,
        total_travel_time_sec=0,
        interval_miles=10,
        departure_utc=DEPART,
    )
    assert len(single) == 1
    assert single[0].mile_marker == 0.0
    assert single[0].segment_miles == 0.0
    assert simplify_polyline_rdp((LatLon(1.0, 2.0), LatLon(1.0, 2.0), LatLon(1.0, 2.0))) == (
        (2.0, 1.0),
        (2.0, 1.0),
    )


@pytest.mark.parametrize(
    ("driving_hours", "expected_rest_hours"),
    [
        pytest.param(7.99, 0.0, id="under-8h"),
        pytest.param(10.0, 0.5, id="break-only"),
        pytest.param(21.0, 10.5 + 0.5, id="second-shift-break"),
        pytest.param(0.0, 0.0, id="zero"),
    ],
)
def test_route_travel_time_hos_totals(driving_hours: float, expected_rest_hours: float) -> None:
    """Route arrival adds solo-driver FMCSA rest only when HOS is enabled."""
    driving_sec = round(driving_hours * 3600)
    assert compute_route_travel_time_sec(driving_sec, apply_hos_breaks=False) == driving_sec
    assert compute_route_travel_time_sec(driving_sec, apply_hos_breaks=True) == driving_sec + round(
        expected_rest_hours * 3600,
    )


def test_reason_does_not_claim_a_weather_tie_when_nothing_is_forecast() -> None:
    """Quota-exhausted or outage runs rank on time alone and must say so."""
    ranked = rank_routes(
        [
            _route("route-b", 4000, _metrics(avg=None, coverage=0.0)),
            _route("route-a", 3400, _metrics(avg=None, coverage=0.0)),
        ],
    )
    assert build_recommendation_reason(ranked) == (
        "No weather forecast available yet; ranked by travel time; 10 min faster than Route B."
    )


def test_reason_never_prints_equal_averages_for_a_win() -> None:
    """1.052 vs 1.054 must not read as "1.05 vs. 1.05" when lower average risk decides."""
    ranked = rank_routes(
        [
            _route("route-c", 3000, _metrics(avg=1.054)),
            _route("route-b", 3600, _metrics(avg=1.052)),
        ],
    )
    assert build_recommendation_reason(ranked) == (
        "Tied on Severe and High miles; lower average risk (1.052 on Route B vs. 1.054 on Route C)."
    )
