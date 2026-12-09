"""Unit tests for weather risk thresholds, load-weight overrides, ranking, and explanations."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from routing.services.risk_engine import (
    aggregate_route_metrics,
    build_recommendation_reason,
    classify_rain_risk,
    classify_snow_risk,
    classify_weather_reading,
    classify_wind_risk,
    evaluate_checkpoint,
    is_delay_recommended,
    rank_routes,
    score_heatmap_series,
)
from routing.types import (
    CheckpointEvaluation,
    RiskTier,
    RouteMetrics,
    SampledCheckpoint,
    UnrankedRoute,
    WeatherReading,
)


def _sample_cp(
    index: int,
    *,
    mile_marker: float,
    segment_miles: float,
) -> SampledCheckpoint:
    """Build a minimal SampledCheckpoint fixture."""
    return SampledCheckpoint(
        index=index,
        mile_marker=mile_marker,
        segment_miles=segment_miles,
        lat=37.0,
        lon=-113.0,
        driving_sec=index * 1800,
        elapsed_sec=index * 1800,
        eta_utc=datetime(2026, 12, 8, 16, 0, tzinfo=UTC),
        local_tz="America/Denver",
    )


def _unranked_route(
    route_id: str,
    label: str,
    *,
    no_travel: float = 0.0,
    severe: float = 0.0,
    high: float = 0.0,
    moderate: float = 0.0,
    low: float = 100.0,
    avg_risk: float | None = 1.0,
    coverage_pct: float = 100.0,
    travel_time_sec: int = 3600,
) -> UnrankedRoute:
    """Build a minimal UnrankedRoute fixture for ranking/explainer tests."""
    return UnrankedRoute(
        route_id=route_id,
        is_detour_fallback=False,
        label=label,
        distance_miles=100.0,
        travel_time_sec=travel_time_sec,
        arrival_utc=datetime(2026, 12, 8, 17, 0, tzinfo=UTC),
        coordinates_lon_lat=((-118.0, 34.0), (-105.0, 39.7)),
        metrics=RouteMetrics(
            no_travel_miles=no_travel,
            severe_miles=severe,
            high_miles=high,
            moderate_miles=moderate,
            low_miles=low,
            avg_risk=avg_risk,
            forecast_coverage_pct=coverage_pct,
        ),
        checkpoints=(),
    )


@pytest.mark.parametrize(
    ("tier", "expected_label"),
    [
        (RiskTier.LOW, "Low"),
        (RiskTier.MODERATE, "Moderate"),
        (RiskTier.HIGH, "High"),
        (RiskTier.SEVERE, "Severe"),
        (RiskTier.NO_TRAVEL, "No Travel"),
    ],
)
def test_risk_tier_labels_match_assessment_spec(tier: RiskTier, expected_label: str) -> None:
    """RiskTier enum values and human-readable labels align with the assessment rubric."""
    assert tier.label == expected_label


@pytest.mark.parametrize(
    ("wind_mph", "expected_tier"),
    [
        (24.9, RiskTier.LOW),
        (25.0, RiskTier.MODERATE),
        (34.9, RiskTier.MODERATE),
        (35.0, RiskTier.HIGH),
        (44.9, RiskTier.HIGH),
        (45.0, RiskTier.SEVERE),
        (54.9, RiskTier.SEVERE),
        (55.0, RiskTier.NO_TRAVEL),
    ],
)
def test_wind_threshold_boundaries_with_light_load(
    wind_mph: float,
    expected_tier: RiskTier,
) -> None:
    """Wind boundaries escalate conservatively under light cargo loads (<= 30,000 lb)."""
    tier, _reason = classify_wind_risk(wind_mph, load_weight_lb=20_000)
    assert tier == expected_tier


@pytest.mark.parametrize(
    ("rain_in_hr", "expected_tier"),
    [
        (0.09, RiskTier.LOW),
        (0.10, RiskTier.MODERATE),
        (0.24, RiskTier.MODERATE),
        (0.25, RiskTier.HIGH),
        (0.49, RiskTier.HIGH),
        (0.50, RiskTier.SEVERE),
        (1.00, RiskTier.SEVERE),
        (1.01, RiskTier.NO_TRAVEL),
    ],
)
def test_rain_threshold_boundaries(rain_in_hr: float, expected_tier: RiskTier) -> None:
    """Rain boundaries use conservative half-open escalation at shared endpoints."""
    tier, _reason = classify_rain_risk(rain_in_hr)
    assert tier == expected_tier


@pytest.mark.parametrize(
    ("snow_in_hr", "expected_tier"),
    [
        (0.49, RiskTier.LOW),
        (0.50, RiskTier.MODERATE),
        (0.99, RiskTier.MODERATE),
        (1.00, RiskTier.HIGH),
        (1.99, RiskTier.HIGH),
        (2.00, RiskTier.SEVERE),
        (3.00, RiskTier.SEVERE),
        (3.01, RiskTier.NO_TRAVEL),
    ],
)
def test_snow_threshold_boundaries(snow_in_hr: float, expected_tier: RiskTier) -> None:
    """Snowfall boundaries use conservative half-open escalation at shared endpoints."""
    tier, _reason = classify_snow_risk(snow_in_hr)
    assert tier == expected_tier


@pytest.mark.parametrize(
    ("wind_mph", "load_weight_lb", "expected_tier"),
    [
        (46.0, 29_999, RiskTier.SEVERE),
        (46.0, 30_000, RiskTier.SEVERE),
        (46.0, 30_001, RiskTier.NO_TRAVEL),
        (40.0, 40_000, RiskTier.HIGH),
        (40.0, 40_001, RiskTier.SEVERE),
        (46.0, 45_000, RiskTier.NO_TRAVEL),
        (55.0, 0, RiskTier.NO_TRAVEL),
    ],
)
def test_load_weight_wind_escalation_precedence(
    wind_mph: float,
    load_weight_lb: int,
    expected_tier: RiskTier,
) -> None:
    """Top-down load-weight precedence escalates 45-54 mph >30k lb to No Travel before >40k lb."""
    tier, _reason = classify_wind_risk(wind_mph, load_weight_lb)
    assert tier == expected_tier


def test_multi_hazard_resolution_combines_matching_top_triggers() -> None:
    """Multi-hazard evaluation selects maximum tier and records matching trigger reasons."""
    weather = WeatherReading(wind_mph=40.0, wind_gusts_mph=52.0, rain_in_hr=0.60, snow_in_hr=0.0)
    tier, reason = classify_weather_reading(weather, load_weight_lb=42_000)

    assert tier == RiskTier.SEVERE
    assert "Wind 40.0 mph + load > 40,000 lb" in reason
    assert "Rain 0.60 in/hr" in reason


def test_checkpoint_names_every_hazard_tied_at_the_top_tier() -> None:
    """Tied hazards are all named, so the map can show each weather icon behind the tier."""
    checkpoint = evaluate_checkpoint(
        _sample_cp(0, mile_marker=0.0, segment_miles=25.0),
        weather=WeatherReading(wind_mph=40.0, wind_gusts_mph=52.0, rain_in_hr=0.60, snow_in_hr=0.0),
        load_weight_lb=42_000,
        forecast_available=True,
    )
    assert checkpoint.risk_level == RiskTier.SEVERE
    assert checkpoint.trigger_metrics == ("wind", "rain")


def test_checkpoint_names_only_the_hazard_that_set_the_tier() -> None:
    """A lower-tier hazard is left out: moderate rain under high snow names snow only."""
    checkpoint = evaluate_checkpoint(
        _sample_cp(0, mile_marker=0.0, segment_miles=25.0),
        weather=WeatherReading(wind_mph=10.0, wind_gusts_mph=15.0, rain_in_hr=0.12, snow_in_hr=1.2),
        load_weight_lb=20_000,
        forecast_available=True,
    )
    assert checkpoint.risk_level == RiskTier.HIGH
    assert checkpoint.trigger_metrics == ("snow",)


def test_checkpoint_names_no_hazard_when_low_or_unforecast() -> None:
    """Calm weather and missing forecasts carry no trigger metric."""
    calm = evaluate_checkpoint(
        _sample_cp(0, mile_marker=0.0, segment_miles=25.0),
        weather=WeatherReading(wind_mph=8.0, wind_gusts_mph=12.0, rain_in_hr=0.0, snow_in_hr=0.0),
        load_weight_lb=42_000,
        forecast_available=True,
    )
    missing = evaluate_checkpoint(
        _sample_cp(1, mile_marker=25.0, segment_miles=25.0),
        weather=None,
        load_weight_lb=42_000,
        forecast_available=False,
    )
    assert calm.trigger_metrics == ()
    assert missing.trigger_metrics == ()


def test_aggregate_route_metrics_excludes_missing_forecasts_and_guards_zero_coverage() -> None:
    """Missing forecast segments do not dilute avg_risk toward zero, and 0% returns None."""
    cp1 = evaluate_checkpoint(
        _sample_cp(0, mile_marker=0.0, segment_miles=25.0),
        weather=WeatherReading(wind_mph=46.0, wind_gusts_mph=55.0, rain_in_hr=0.0, snow_in_hr=0.0),
        load_weight_lb=20_000,
        forecast_available=True,
    )
    cp2 = evaluate_checkpoint(
        _sample_cp(1, mile_marker=50.0, segment_miles=25.0),
        weather=None,
        load_weight_lb=20_000,
        forecast_available=False,
    )

    metrics = aggregate_route_metrics((cp1, cp2), total_distance_miles=50.0)
    assert metrics.severe_miles == pytest.approx(25.0)
    assert metrics.forecast_coverage_pct == pytest.approx(50.0)
    assert metrics.avg_risk == pytest.approx(4.0)

    uncovered_only = aggregate_route_metrics((cp2,), total_distance_miles=25.0)
    assert uncovered_only.avg_risk is None
    assert uncovered_only.forecast_coverage_pct == pytest.approx(0.0)


def test_route_ranking_priorities_and_explanations() -> None:
    """Strict 5-level lexicographic ranking covers Priorities #0-#4 and coverage warnings."""
    # Priority 0: avoids No Travel even with more Severe miles
    r_no_travel = _unranked_route("route-a", "Route A (via I-80)", no_travel=10.0, severe=0.0)
    r_safe = _unranked_route("route-b", "Route B (via I-70)", no_travel=0.0, severe=25.0)
    ranked_p0 = rank_routes((r_no_travel, r_safe))
    assert ranked_p0[0].route_id == "route-b"
    assert "Avoids No Travel hazards" in build_recommendation_reason(ranked_p0)
    assert not is_delay_recommended(ranked_p0)
    assert is_delay_recommended(rank_routes((r_no_travel,)))

    # Priority 1 -> 2 -> 3 -> 4 tie-breaking
    r_fast_high = _unranked_route(
        "route-a",
        "Route A (via I-15)",
        severe=0.0,
        high=50.0,
        avg_risk=1.8,
        travel_time_sec=3600,
    )
    r_less_high = _unranked_route(
        "route-b",
        "Route B (via I-40)",
        severe=0.0,
        high=25.0,
        avg_risk=1.9,
        travel_time_sec=5400,
    )
    ranked_p2 = rank_routes((r_fast_high, r_less_high))
    assert ranked_p2[0].route_id == "route-b"
    assert "fewest High-risk miles" in build_recommendation_reason(ranked_p2)

    # Priority 4 (travel time) + coverage gap (> 10%) caveat
    r_slow = _unranked_route("route-a", "Route A", avg_risk=1.2, travel_time_sec=7200)
    r_fast = _unranked_route(
        "route-b",
        "Route B",
        avg_risk=1.2,
        coverage_pct=80.0,
        travel_time_sec=5400,
    )
    ranked_p4 = rank_routes((r_slow, r_fast))
    reason = build_recommendation_reason(ranked_p4)
    assert "30 min faster than Route A" in reason
    assert "forecast coverage is 80% vs. 100%" in reason

    assert build_recommendation_reason(()) == "No viable truck routes found."
    assert (
        build_recommendation_reason(rank_routes((r_slow,)))
        == "Only viable truck corridor returned for this trip."
    )


def test_score_heatmap_series_matches_load_weight_escalation() -> None:
    """Backend heatmap risk[49] reflects load-weight escalation identically to checkpoints."""
    light = score_heatmap_series(
        (20.0, 40.0, 46.0),
        (0.0, 0.0, 0.0),
        (0.0, 0.0, 0.0),
        load_weight_lb=25_000,
    )
    heavy = score_heatmap_series(
        (20.0, 40.0, 46.0),
        (0.0, 0.0, 0.0),
        (0.0, 0.0, 0.0),
        load_weight_lb=45_000,
    )
    assert light == (1, 3, 4)
    assert heavy == (1, 4, 5)


def test_evaluate_checkpoint_preserves_stale_flag() -> None:
    """Stale weather flag propagates when forecast_available=True."""
    cp: CheckpointEvaluation = evaluate_checkpoint(
        _sample_cp(0, mile_marker=0.0, segment_miles=12.5),
        weather=WeatherReading(wind_mph=10.0, wind_gusts_mph=15.0, rain_in_hr=0.0, snow_in_hr=0.0),
        load_weight_lb=20_000,
        forecast_available=True,
        stale=True,
    )
    assert cp.stale is True
    assert cp.risk_level == RiskTier.LOW
