"""Single-source-of-truth weather risk thresholds, load escalations, ranking, and explainer."""

from __future__ import annotations

from collections.abc import Sequence

from routing.types import (
    CheckpointEvaluation,
    EvaluatedRoute,
    RiskTier,
    RouteMetrics,
    SampledCheckpoint,
    UnrankedRoute,
    WeatherMetric,
    WeatherReading,
)


def classify_wind_risk(wind_mph: float, load_weight_lb: int) -> tuple[RiskTier, str]:
    """Classify sustained wind speed (mph) with top-down cargo load-weight escalations."""
    if wind_mph >= 55.0:
        return RiskTier.NO_TRAVEL, f"Wind {wind_mph:.1f} mph (>= 55 mph)"
    if wind_mph >= 45.0:
        if load_weight_lb > 30_000:
            return RiskTier.NO_TRAVEL, f"Wind {wind_mph:.1f} mph + load > 30,000 lb"
        return RiskTier.SEVERE, f"Wind {wind_mph:.1f} mph"
    if wind_mph >= 35.0:
        if load_weight_lb > 40_000:
            return RiskTier.SEVERE, f"Wind {wind_mph:.1f} mph + load > 40,000 lb"
        return RiskTier.HIGH, f"Wind {wind_mph:.1f} mph"
    if wind_mph >= 25.0:
        return RiskTier.MODERATE, f"Wind {wind_mph:.1f} mph"
    return RiskTier.LOW, "Calm/normal wind"


def _precip_risk(
    rate_in_hr: float,
    no_travel_above: float,
    ladder: tuple[tuple[float, RiskTier], ...],
    hazard: str,
    clear_label: str,
) -> tuple[RiskTier, str]:
    """Classify precipitation intensity (in/hr) against a shared severity ladder."""
    if rate_in_hr > no_travel_above:
        return (
            RiskTier.NO_TRAVEL,
            f"{hazard} {rate_in_hr:.2f} in/hr (> {no_travel_above:.2f} in/hr)",
        )
    for threshold, tier in ladder:
        if rate_in_hr >= threshold:
            return tier, f"{hazard} {rate_in_hr:.2f} in/hr"
    return RiskTier.LOW, clear_label


def classify_rain_risk(rain_in_hr: float) -> tuple[RiskTier, str]:
    """Classify liquid precipitation (rain + showers, in/hr) using conservative boundaries."""
    ladder = ((0.50, RiskTier.SEVERE), (0.25, RiskTier.HIGH), (0.10, RiskTier.MODERATE))
    return _precip_risk(rain_in_hr, 1.00, ladder, "Rain", "Light/no rain")


def classify_snow_risk(snow_in_hr: float) -> tuple[RiskTier, str]:
    """Classify snowfall intensity (in/hr) using conservative boundaries."""
    ladder = ((2.0, RiskTier.SEVERE), (1.0, RiskTier.HIGH), (0.5, RiskTier.MODERATE))
    return _precip_risk(snow_in_hr, 3.0, ladder, "Snow", "Light/no snow")


type HazardResult = tuple[WeatherMetric, RiskTier, str]


def _classify_hazards(weather: WeatherReading, load_weight_lb: int) -> tuple[HazardResult, ...]:
    """Classify wind, rain and snow separately, each tagged with the metric it came from."""
    return (
        ("wind", *classify_wind_risk(weather.wind_mph, load_weight_lb)),
        ("rain", *classify_rain_risk(weather.rain_in_hr)),
        ("snow", *classify_snow_risk(weather.snow_in_hr)),
    )


def resolve_weather_reading(
    weather: WeatherReading, load_weight_lb: int
) -> tuple[RiskTier, str, tuple[WeatherMetric, ...]]:
    """Resolve multi-hazard weather into the top tier, its reason, and the metrics behind it.

    Ties keep every hazard at the top tier; Low conditions name no metric.
    """
    results = _classify_hazards(weather, load_weight_lb)
    top_tier = max(tier for _metric, tier, _reason in results)
    if top_tier == RiskTier.LOW:
        return RiskTier.LOW, "Clear / low-risk conditions", ()
    top = [result for result in results if result[1] == top_tier]
    reason = "; ".join(text for _metric, _tier, text in top)
    return top_tier, reason, tuple(metric for metric, _tier, _text in top)


def classify_weather_reading(weather: WeatherReading, load_weight_lb: int) -> tuple[RiskTier, str]:
    """Resolve multi-hazard weather into the highest RiskTier and combined trigger reason."""
    tier, reason, _metrics = resolve_weather_reading(weather, load_weight_lb)
    return tier, reason


def evaluate_checkpoint(
    sampled: SampledCheckpoint,
    *,
    weather: WeatherReading | None,
    load_weight_lb: int,
    forecast_available: bool,
    stale: bool = False,
) -> CheckpointEvaluation:
    """Evaluate a sampled route checkpoint against weather and cargo load rules."""
    resolved = (
        resolve_weather_reading(weather, load_weight_lb)
        if forecast_available and weather is not None
        else None
    )
    has_wx = resolved is not None
    tier, reason, metrics = resolved if resolved is not None else (None, None, ())
    return CheckpointEvaluation(
        index=sampled.index,
        mile_marker=sampled.mile_marker,
        segment_miles=sampled.segment_miles,
        lat=sampled.lat,
        lon=sampled.lon,
        elapsed_sec=sampled.elapsed_sec,
        eta_utc=sampled.eta_utc,
        local_tz=sampled.local_tz,
        forecast_available=has_wx,
        stale=stale if has_wx else False,
        weather=weather if has_wx else None,
        risk_level=tier,
        risk_label=tier.label if tier is not None else None,
        trigger_reason=reason,
        trigger_metrics=metrics,
    )


def aggregate_route_metrics(
    checkpoints: Sequence[CheckpointEvaluation],
    *,
    total_distance_miles: float,
) -> RouteMetrics:
    """Aggregate mileage by risk tier and compute avg_risk strictly over forecast-covered miles."""
    tier_miles: dict[RiskTier, float] = dict.fromkeys(RiskTier, 0.0)
    weighted_risk_sum = 0.0

    for cp in checkpoints:
        if not cp.forecast_available or cp.risk_level is None:
            continue
        tier_miles[cp.risk_level] += cp.segment_miles
        weighted_risk_sum += int(cp.risk_level) * cp.segment_miles

    covered_miles = sum(tier_miles.values())
    denom_total = (
        total_distance_miles
        if total_distance_miles > 0.0
        else sum(cp.segment_miles for cp in checkpoints)
    )
    coverage_pct = min(100.0, (covered_miles / denom_total) * 100.0) if denom_total > 0.0 else 0.0
    avg_risk = (weighted_risk_sum / covered_miles) if covered_miles > 0.0 else None

    return RouteMetrics(
        no_travel_miles=tier_miles[RiskTier.NO_TRAVEL],
        severe_miles=tier_miles[RiskTier.SEVERE],
        high_miles=tier_miles[RiskTier.HIGH],
        moderate_miles=tier_miles[RiskTier.MODERATE],
        low_miles=tier_miles[RiskTier.LOW],
        avg_risk=avg_risk,
        forecast_coverage_pct=coverage_pct,
    )


def _route_sort_key(route: UnrankedRoute) -> tuple[float, float, float, float, int, str]:
    """Build the 5-level safety-first lexicographic ranking key."""
    m = route.metrics
    avg_key = round(m.avg_risk, 4) if m.avg_risk is not None else float("inf")
    return (
        round(m.no_travel_miles, 2),
        round(m.severe_miles, 2),
        round(m.high_miles, 2),
        avg_key,
        route.travel_time_sec,
        route.route_id,
    )


def rank_routes(candidates: Sequence[UnrankedRoute]) -> tuple[EvaluatedRoute, ...]:
    """Rank candidate routes lexicographically and tag #1 as recommended."""
    ordered = sorted(candidates, key=_route_sort_key)
    return tuple(
        EvaluatedRoute(
            route_id=cand.route_id,
            rank=idx + 1,
            is_recommended=(idx == 0),
            is_detour_fallback=cand.is_detour_fallback,
            label=cand.label,
            distance_miles=cand.distance_miles,
            travel_time_sec=cand.travel_time_sec,
            arrival_utc=cand.arrival_utc,
            coordinates_lon_lat=cand.coordinates_lon_lat,
            metrics=cand.metrics,
            checkpoints=cand.checkpoints,
        )
        for idx, cand in enumerate(ordered)
    )


def _short_route_name(label: str) -> str:
    """Extract concise route prefix such as 'Route A' from a full route label."""
    return label.split(" (", 1)[0].strip() or label


def _format_distinct_pair(first: float, second: float) -> tuple[str, str]:
    """Format two averages with the fewest decimals (2-4) that show them as different."""
    for decimals in (2, 3):
        left, right = f"{first:.{decimals}f}", f"{second:.{decimals}f}"
        if left != right:
            return left, right
    return f"{first:.4f}", f"{second:.4f}"


def _compare_primary_factor(best: EvaluatedRoute, runner_up: EvaluatedRoute) -> str:
    """Explain the exact priority level where Route #1 outperformed Route #2."""
    b_name = _short_route_name(best.label)
    s_name = _short_route_name(runner_up.label)
    bm = best.metrics
    sm = runner_up.metrics

    if round(bm.no_travel_miles, 2) < round(sm.no_travel_miles, 2):
        if round(bm.no_travel_miles, 2) == 0.0:
            return (
                f"Avoids No Travel hazards (0 mi on {b_name} "
                f"vs. {sm.no_travel_miles:.0f} mi on {s_name})."
            )
        return (
            f"Fewest No Travel hazard miles ({bm.no_travel_miles:.0f} mi on {b_name} "
            f"vs. {sm.no_travel_miles:.0f} mi on {s_name})."
        )
    if round(bm.severe_miles, 2) < round(sm.severe_miles, 2):
        return (
            f"Fewest Severe weather miles ({bm.severe_miles:.0f} mi on {b_name} "
            f"vs. {sm.severe_miles:.0f} mi on {s_name})."
        )
    if round(bm.high_miles, 2) < round(sm.high_miles, 2):
        return (
            f"Tied on Severe miles; fewest High-risk miles ({bm.high_miles:.0f} mi on {b_name} "
            f"vs. {sm.high_miles:.0f} mi on {s_name})."
        )
    if (
        bm.avg_risk is not None
        and sm.avg_risk is not None
        and round(bm.avg_risk, 4) < round(sm.avg_risk, 4)
    ):
        best_avg, runner_avg = _format_distinct_pair(bm.avg_risk, sm.avg_risk)
        return (
            f"Tied on Severe and High miles; lower average risk ({best_avg} on {b_name} "
            f"vs. {runner_avg} on {s_name})."
        )
    if bm.avg_risk is not None and sm.avg_risk is None:
        return f"Tied on Severe and High miles; {b_name} has available forecast coverage."
    tie_prefix = (
        "No weather forecast available yet; ranked by travel time"
        if bm.avg_risk is None and sm.avg_risk is None
        else "Tied on weather risk"
    )
    if runner_up.travel_time_sec > best.travel_time_sec:
        diff_min = max(1, round((runner_up.travel_time_sec - best.travel_time_sec) / 60))
        return f"{tie_prefix}; {diff_min} min faster than {s_name}."
    return f"Tied on weather risk and travel time with {s_name}."


def build_recommendation_reason(ranked_routes: Sequence[EvaluatedRoute]) -> str:
    """Build a human-readable explanation for why the #1 route won."""
    if not ranked_routes:
        return "No viable truck routes found."
    if len(ranked_routes) == 1:
        return "Only viable truck corridor returned for this trip."

    best = ranked_routes[0]
    runner_up = ranked_routes[1]
    reason = _compare_primary_factor(best, runner_up)

    b_cov = best.metrics.forecast_coverage_pct
    s_cov = runner_up.metrics.forecast_coverage_pct
    if abs(b_cov - s_cov) > 10.0:
        b_name = _short_route_name(best.label)
        s_name = _short_route_name(runner_up.label)
        reason = (
            f"{reason} Note: {b_name} forecast coverage is {b_cov:.0f}% "
            f"vs. {s_cov:.0f}% on {s_name}."
        )
    return reason


def is_delay_recommended(ranked_routes: Sequence[EvaluatedRoute]) -> bool:
    """Return True if even the #1 recommended route has No Travel hazard mileage."""
    return bool(ranked_routes) and round(ranked_routes[0].metrics.no_travel_miles, 2) > 0.0


def score_heatmap_series(
    wind_mph: Sequence[float],
    rain_in_hr: Sequence[float],
    snow_in_hr: Sequence[float],
    *,
    load_weight_lb: int,
) -> tuple[int, ...]:
    """Precompute combined RiskTier integers (1..5) for every hour of a heatmap cell."""
    return tuple(
        int(
            max(
                classify_wind_risk(wind, load_weight_lb)[0],
                classify_rain_risk(rain)[0],
                classify_snow_risk(snow)[0],
            )
        )
        for wind, rain, snow in zip(wind_mph, rain_in_hr, snow_in_hr, strict=True)
    )
