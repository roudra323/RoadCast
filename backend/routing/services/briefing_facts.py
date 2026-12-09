"""Pure builder for the compact, already-decided trip facts an AI briefing may narrate.

Every value here comes from the finished analysis: risk levels, ranking and reasons are computed
by risk_engine.py, and times are pre-formatted in the relevant local time zone so the model never
does scoring, ranking or time-zone math itself.
"""

from __future__ import annotations

from datetime import datetime
from typing import Final
from zoneinfo import ZoneInfo

from routing.types import (
    AnalyzeTripCommand,
    AnalyzeTripResult,
    CheckpointEvaluation,
    EvaluatedRoute,
    RiskTier,
)

MAX_LABEL_CHARS: Final[int] = 80
MAX_STRETCHES_PER_ROUTE: Final[int] = 3

type Facts = dict[str, object]


def format_local_time(value_utc: datetime, iana_tz: str) -> str:
    """Format an instant as 'Dec 10, 4:38 AM MST' in the given IANA time zone."""
    local = value_utc.astimezone(ZoneInfo(iana_tz))
    hour_12 = local.hour % 12 or 12
    return f"{local:%b} {local.day}, {hour_12}:{local:%M} {local:%p} {local.tzname()}"


def format_duration(total_sec: int) -> str:
    """Format a duration as '9h 29m'."""
    hours, remainder = divmod(max(0, total_sec), 3600)
    return f"{hours}h {remainder // 60:02d}m"


def clean_label(label: str) -> str:
    """Collapse whitespace and cap a user-influenced place label before it reaches a prompt."""
    return " ".join(label.split())[:MAX_LABEL_CHARS]


def _stretch_facts(checkpoint: CheckpointEvaluation) -> Facts:
    """Describe one flagged checkpoint with its local arrival time and decided reason."""
    return {
        "mile": round(checkpoint.mile_marker),
        "risk": checkpoint.risk_label,
        "arrives_local": format_local_time(checkpoint.eta_utc, checkpoint.local_tz),
        "reason": checkpoint.trigger_reason,
    }


def worst_stretches(route: EvaluatedRoute) -> list[Facts]:
    """Return up to three Moderate-or-worse checkpoints, most severe first, then by mile."""
    flagged = [
        cp
        for cp in route.checkpoints
        if cp.risk_level is not None and cp.risk_level >= RiskTier.MODERATE
    ]
    flagged.sort(key=lambda cp: (-int(cp.risk_level or 0), cp.mile_marker))
    return [_stretch_facts(cp) for cp in flagged[:MAX_STRETCHES_PER_ROUTE]]


def _route_facts(route: EvaluatedRoute, destination_tz: str) -> Facts:
    """Summarize one ranked route using the backend's own metrics."""
    metrics = route.metrics
    return {
        "rank": route.rank,
        "name": route.label,
        "recommended": route.is_recommended,
        "detour": route.is_detour_fallback,
        "drive_time": format_duration(route.travel_time_sec),
        "distance_miles": round(route.distance_miles),
        "arrives_local": format_local_time(route.arrival_utc, destination_tz),
        "miles_by_risk": {
            "no_travel": round(metrics.no_travel_miles),
            "severe": round(metrics.severe_miles),
            "high": round(metrics.high_miles),
            "moderate": round(metrics.moderate_miles),
            "low": round(metrics.low_miles),
        },
        "average_risk_1_to_5": (
            round(metrics.avg_risk, 2) if metrics.avg_risk is not None else None
        ),
        "forecast_coverage_pct": round(metrics.forecast_coverage_pct),
        "worst_stretches": worst_stretches(route),
    }


def build_trip_facts(result: AnalyzeTripResult, command: AnalyzeTripCommand) -> Facts:
    """Build the full fact sheet for one analysis; the only input an AI briefing receives."""
    return {
        "trip": {
            "origin": clean_label(command.origin.label),
            "destination": clean_label(command.destination.label),
            "departs_local": format_local_time(result.departure_utc, result.origin_tz),
            "cargo_weight_lb": command.load_weight_lb,
            "checkpoint_every_miles": command.interval_miles,
            "hos_breaks_included": result.hos_applied,
            "demo_storm_mode": command.demo_storm_mode,
            "some_forecasts_from_cache": result.stale_weather_used,
            "delay_recommended": result.delay_recommended,
            "route_notice": result.route_notice,
        },
        "why_route_1_won": result.recommendation_reason,
        "routes": [_route_facts(route, result.destination_tz) for route in result.routes],
    }
