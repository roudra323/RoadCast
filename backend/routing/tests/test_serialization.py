"""Tests for the analyze response serializer's numeric precision."""

from __future__ import annotations

from datetime import UTC, datetime

from routing.services.orchestrator import serialize_trip_result
from routing.types import AnalyzeTripResult, EvaluatedRoute, HeatmapPayload, RouteMetrics

DEPART_UTC = datetime(2026, 12, 10, 9, 0, tzinfo=UTC)


def _route(route_id: str, avg_risk: float | None) -> EvaluatedRoute:
    """Build a minimal ranked route with the given average risk."""
    return EvaluatedRoute(
        route_id=route_id,
        rank=1,
        is_recommended=True,
        is_detour_fallback=False,
        label=route_id,
        distance_miles=100.0,
        travel_time_sec=3600,
        arrival_utc=DEPART_UTC,
        coordinates_lon_lat=(),
        metrics=RouteMetrics(
            no_travel_miles=0.0,
            severe_miles=0.0,
            high_miles=0.0,
            moderate_miles=0.0,
            low_miles=100.0,
            avg_risk=avg_risk,
            forecast_coverage_pct=100.0,
        ),
        checkpoints=(),
    )


def test_avg_risk_is_sent_at_full_precision() -> None:
    """The UI chooses display decimals, so 1.04812 must not arrive as 1.05."""
    result = AnalyzeTripResult(
        departure_utc=DEPART_UTC,
        origin_tz="UTC",
        destination_tz="UTC",
        routes_requested=3,
        routes_found=2,
        route_notice=None,
        delay_recommended=False,
        hos_applied=False,
        stale_weather_used=False,
        recommended_route_id="route-a",
        recommendation_reason="",
        routes=(_route("route-a", 1.04812), _route("route-b", None)),
        heatmap=HeatmapPayload(
            status="ok", base_utc=DEPART_UTC, hours=49, grid_step_deg=0.2, points=()
        ),
        debug=None,
    )
    routes = serialize_trip_result(result)["routes"]
    assert isinstance(routes, list)
    assert [route["metrics"]["avg_risk"] for route in routes] == [1.04812, None]
