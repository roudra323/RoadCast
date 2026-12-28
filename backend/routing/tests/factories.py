"""Builders and a fake AI chain shared by several test modules."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

import pytest

from routing.services import ai_chain
from routing.types import (
    AnalyzeTripCommand,
    AnalyzeTripResult,
    CheckpointEvaluation,
    EvaluatedRoute,
    HeatmapPayload,
    LocationInput,
    RiskTier,
    RouteMetrics,
)

DEPART_UTC = datetime(2026, 12, 10, 9, 45, tzinfo=UTC)


@dataclass(frozen=True, slots=True)
class AiAnswer:
    """Raw answer and model id; passed as `parse` to see exactly what a provider returned."""

    payload: object
    model: str


def fake_ai(monkeypatch: pytest.MonkeyPatch, payload: object) -> list[str]:
    """Answer every AI request with payload, still parsed by the feature; record the prompts."""
    prompts: list[str] = []

    def _generate(*, user_text: str, parse: Callable[[object, str], object], **_: object) -> object:
        prompts.append(user_text)
        return parse(payload, "model-a")

    monkeypatch.setattr(ai_chain, "generate_json", _generate)
    return prompts


def make_checkpoint(mile: float, tier: RiskTier | None, reason: str | None) -> CheckpointEvaluation:
    """Build a Denver-zone checkpoint with the given decided risk tier."""
    return CheckpointEvaluation(
        index=int(mile),
        mile_marker=mile,
        segment_miles=25.0,
        lat=40.0,
        lon=-105.0,
        elapsed_sec=int(mile * 60),
        eta_utc=datetime(2026, 12, 10, 11, 38, tzinfo=UTC),
        local_tz="America/Denver",
        forecast_available=tier is not None,
        stale=False,
        weather=None,
        risk_level=tier,
        risk_label=tier.label if tier is not None else None,
        trigger_reason=reason,
    )


def make_route(rank: int, checkpoints: tuple[CheckpointEvaluation, ...]) -> EvaluatedRoute:
    """Build a ranked route with fixed metrics."""
    return EvaluatedRoute(
        route_id=f"route-{rank}",
        rank=rank,
        is_recommended=rank == 1,
        is_detour_fallback=False,
        label=f"via Road {rank}",
        distance_miles=539.4,
        travel_time_sec=27_780,
        arrival_utc=datetime(2026, 12, 10, 17, 28, tzinfo=UTC),
        coordinates_lon_lat=(),
        metrics=RouteMetrics(
            no_travel_miles=0.0,
            severe_miles=25.0,
            high_miles=0.0,
            moderate_miles=0.0,
            low_miles=514.4,
            avg_risk=1.1449,
            forecast_coverage_pct=100.0,
        ),
        checkpoints=checkpoints,
    )


def make_trip() -> tuple[AnalyzeTripResult, AnalyzeTripCommand]:
    """Build a small finished analysis and the command that produced it."""
    checkpoints = (
        make_checkpoint(25, RiskTier.LOW, None),
        make_checkpoint(125, RiskTier.SEVERE, "Wind 35.9 mph + load > 40,000 lb"),
        make_checkpoint(150, RiskTier.MODERATE, "Wind 26 mph"),
        make_checkpoint(175, None, None),
    )
    result = AnalyzeTripResult(
        departure_utc=DEPART_UTC,
        origin_tz="America/Denver",
        destination_tz="America/Denver",
        routes_requested=3,
        routes_found=1,
        route_notice=None,
        delay_recommended=False,
        hos_applied=False,
        stale_weather_used=False,
        recommended_route_id="route-1",
        recommendation_reason="Only route.",
        routes=(make_route(1, checkpoints),),
        heatmap=HeatmapPayload(
            status="ok", base_utc=DEPART_UTC, hours=49, grid_step_deg=0.2, points=()
        ),
        debug=None,
    )
    command = AnalyzeTripCommand(
        origin=LocationInput(lat=39.7, lon=-105.0, label="  Denver,\n CO  "),
        destination=LocationInput(lat=40.8, lon=-111.9, label="Salt Lake City, UT"),
        departure_local="2026-12-10T02:45",
        load_weight_lb=42_000,
        interval_miles=25,
        apply_hos_breaks=False,
        demo_storm_mode=True,
        include_debug=False,
    )
    return result, command
