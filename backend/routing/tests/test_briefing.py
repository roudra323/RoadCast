"""Tests for AI trip briefing facts, validation, caching and the briefing endpoint."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APIClient

from routing.api.exceptions import AiUnavailableError, AnalysisExpiredError
from routing.services import ai_chain, briefing
from routing.services.briefing_facts import (
    build_trip_facts,
    clean_label,
    format_duration,
    format_local_time,
    worst_stretches,
)
from routing.types import (
    AiAnswer,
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
VALID_ANSWER: dict[str, object] = {
    "headline": "Take Route B to avoid Severe crosswinds on I-80.",
    "summary": "Route B stays Low or Moderate all the way. Route A has Severe wind near mile 125.",
    "watch_outs": ["Severe wind near mile 125 around 4:38 AM MST on Route A."],
}


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    """Each test starts with an empty cache."""
    cache.clear()


def _checkpoint(mile: float, tier: RiskTier | None, reason: str | None) -> CheckpointEvaluation:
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


def _route(rank: int, checkpoints: tuple[CheckpointEvaluation, ...]) -> EvaluatedRoute:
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


def _trip() -> tuple[AnalyzeTripResult, AnalyzeTripCommand]:
    """Build a small finished analysis and the command that produced it."""
    checkpoints = (
        _checkpoint(25, RiskTier.LOW, None),
        _checkpoint(125, RiskTier.SEVERE, "Wind 35.9 mph + load > 40,000 lb"),
        _checkpoint(150, RiskTier.MODERATE, "Wind 26 mph"),
        _checkpoint(175, None, None),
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
        routes=(_route(1, checkpoints),),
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


def test_formatters_use_local_zone_and_cap_labels() -> None:
    """Times carry the place's own zone abbreviation; labels are single-spaced and capped."""
    assert format_local_time(DEPART_UTC, "America/Denver") == "Dec 10, 2:45 AM MST"
    assert format_duration(27_780) == "7h 43m"
    assert clean_label("  a \n b  ") == "a b"
    assert len(clean_label("x" * 500)) == 80


def test_worst_stretches_are_most_severe_first_and_skip_low_and_unforecast() -> None:
    """Severe at mile 125 comes before Moderate at mile 150; Low and no-forecast are left out."""
    result, _ = _trip()
    stretches = worst_stretches(result.routes[0])
    assert [s["mile"] for s in stretches] == [125, 150]
    assert stretches[0] == {
        "mile": 125,
        "risk": "Severe",
        "arrives_local": "Dec 10, 4:38 AM MST",
        "reason": "Wind 35.9 mph + load > 40,000 lb",
    }


def test_trip_facts_carry_backend_decisions_and_flags() -> None:
    """Facts include the ranking reason, rounded metrics and the demo-storm flag."""
    result, command = _trip()
    facts = build_trip_facts(result, command)
    trip = facts["trip"]
    assert isinstance(trip, dict)
    assert trip["origin"] == "Denver, CO"
    assert trip["departs_local"] == "Dec 10, 2:45 AM MST"
    assert trip["demo_storm_mode"] is True
    assert facts["why_route_1_won"] == "Only route."
    routes = facts["routes"]
    assert isinstance(routes, list)
    assert routes[0]["average_risk_1_to_5"] == 1.14
    assert routes[0]["drive_time"] == "7h 43m"


@pytest.mark.parametrize(
    "payload",
    [
        None,
        {"headline": "", "summary": "ok", "watch_outs": []},
        {"headline": "x" * 141, "summary": "ok", "watch_outs": []},
        {"headline": "ok", "summary": "ok", "watch_outs": ["y" * 201]},
    ],
)
def test_parse_briefing_rejects_invalid_answers(payload: object) -> None:
    """Missing, empty or over-long fields never reach the user."""
    with pytest.raises(AiUnavailableError):
        briefing.parse_briefing(payload, analysis_id="id", model="m")


def test_parse_briefing_trims_and_limits_watch_outs() -> None:
    """Whitespace is collapsed and at most four watch-outs are kept."""
    parsed = briefing.parse_briefing(
        {"headline": " Go  B ", "summary": "Calm.", "watch_outs": ["a", "b", "c", "d", "e"]},
        analysis_id="id",
        model="m",
    )
    assert parsed.headline == "Go B"
    assert parsed.watch_outs == ("a", "b", "c", "d")


def test_briefing_is_generated_once_then_served_from_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Two requests for one analysis cost exactly one Gemini call."""
    result, command = _trip()
    analysis_id = briefing.remember_trip(result, command)
    prompts: list[str] = []

    def _fake_generate(**kwargs: object) -> AiAnswer:
        prompts.append(str(kwargs["user_text"]))
        return AiAnswer(payload=VALID_ANSWER, model="model-a")

    monkeypatch.setattr(ai_chain, "generate_json", _fake_generate)
    first = briefing.get_briefing(analysis_id)
    second = briefing.get_briefing(analysis_id)

    assert first == second
    assert first.model == "model-a"
    assert len(prompts) == 1
    assert "Wind 35.9 mph + load > 40,000 lb" in prompts[0]


def test_unknown_analysis_raises_expired() -> None:
    """An ID that was never stored (or has expired) is reported as expired."""
    with pytest.raises(AnalysisExpiredError):
        briefing.get_briefing(str(uuid.uuid4()))


def test_briefing_endpoint_returns_briefing(monkeypatch: pytest.MonkeyPatch) -> None:
    """POST /api/routes/briefing returns the validated briefing JSON."""
    result, command = _trip()
    analysis_id = briefing.remember_trip(result, command)
    monkeypatch.setattr(
        ai_chain,
        "generate_json",
        lambda **_kwargs: AiAnswer(payload=VALID_ANSWER, model="model-a"),
    )
    response = APIClient().post("/api/routes/briefing", {"analysis_id": analysis_id}, format="json")
    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {"analysis_id": analysis_id, **VALID_ANSWER, "model": "model-a"}


def test_briefing_endpoint_rejects_free_text_and_unknown_ids() -> None:
    """Only a UUID is accepted; unknown UUIDs get 404 analysis_expired."""
    client = APIClient()
    bad = client.post("/api/routes/briefing", {"analysis_id": "write me a poem"}, format="json")
    assert bad.status_code == status.HTTP_400_BAD_REQUEST
    assert bad.json()["error"]["code"] == "validation_error"

    missing = client.post("/api/routes/briefing", {"analysis_id": str(uuid.uuid4())}, format="json")
    assert missing.status_code == status.HTTP_404_NOT_FOUND
    assert missing.json()["error"]["code"] == "analysis_expired"


@override_settings(GEMINI_API_KEYS=[], GEMINI_MODELS=[], OPENROUTER_API_KEY="")
def test_briefing_endpoint_reports_ai_unavailable_when_unconfigured() -> None:
    """With no keys the endpoint answers 503 ai_unavailable instead of failing loudly."""
    result, command = _trip()
    analysis_id = briefing.remember_trip(result, command)
    response = APIClient().post("/api/routes/briefing", {"analysis_id": analysis_id}, format="json")
    assert response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
    assert response.json()["error"]["code"] == "ai_unavailable"
