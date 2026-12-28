"""Top-level orchestration coordinating routing, weather, risk scoring, and JSON assembly."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Final

from django.conf import settings

from routing.services import tomtom, weather
from routing.services.analysis_facts import save_analysis_facts
from routing.services.geospatial import (
    compute_route_travel_time_sec,
    sample_route_checkpoints,
    simplify_polyline_rdp,
)
from routing.services.heatmap import (
    build_heatmap_payload,
    generate_corridor_grid,
    snap_to_weather_cell,
)
from routing.services.risk_engine import (
    aggregate_route_metrics,
    build_recommendation_reason,
    evaluate_checkpoint,
    is_delay_recommended,
    rank_routes,
)
from routing.services.timezones import parse_origin_departure_to_utc, resolve_timezone
from routing.types import (
    AnalyzeTripCommand,
    AnalyzeTripResult,
    CheckpointEvaluation,
    DebugTelemetry,
    EvaluatedRoute,
    GeocodeMatch,
    HourlyCellForecast,
    RawTomTomRoute,
    SampledCheckpoint,
    UnrankedRoute,
    WeatherBatchOutcome,
)

ROUTES_REQUESTED_COUNT: Final[int] = 3


@dataclass(frozen=True, slots=True)
class _PreparedRoute:
    """Route with sampled full-detail checkpoints and RDP-simplified map coordinates."""

    raw_route: RawTomTomRoute
    sampled: tuple[SampledCheckpoint, ...]
    display_coords: tuple[tuple[float, float], ...]


def _format_utc_iso(value: datetime) -> str:
    """Format an aware datetime as a canonical RFC 3339 UTC timestamp ending in 'Z'."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def geocode_query(query: str) -> tuple[GeocodeMatch, ...]:
    """Resolve an address query via TomTom Search v2 and enrich matches with offline timezones."""
    return tomtom.search_places(query)


def _prepare_routes(
    raw_routes: Sequence[RawTomTomRoute],
    command: AnalyzeTripCommand,
    departure_utc: datetime,
) -> tuple[list[_PreparedRoute], list[tuple[float, float]]]:
    """Sample route checkpoints on full geometry and gather snapped weather cell targets."""
    prepared: list[_PreparedRoute] = []
    checkpoint_cells: list[tuple[float, float]] = []

    for raw in raw_routes:
        sampled = sample_route_checkpoints(
            raw.points,
            total_distance_miles=raw.distance_miles,
            total_travel_time_sec=raw.driving_time_sec,
            interval_miles=command.interval_miles,
            departure_utc=departure_utc,
            apply_hos_breaks=command.apply_hos_breaks,
            step_boundaries=raw.step_boundaries,
        )
        display_coords = simplify_polyline_rdp(raw.points)
        prepared.append(
            _PreparedRoute(raw_route=raw, sampled=sampled, display_coords=display_coords),
        )
        checkpoint_cells.extend(snap_to_weather_cell(cp.lat, cp.lon) for cp in sampled)

    return prepared, checkpoint_cells


def _evaluate_single_route(
    prep: _PreparedRoute,
    *,
    forecasts: Mapping[tuple[float, float], HourlyCellForecast],
    departure_utc: datetime,
    load_weight_lb: int,
    apply_hos_breaks: bool,
) -> UnrankedRoute:
    """Score checkpoints along one route and aggregate its travel time and safety metrics."""
    evaluated_cps: list[CheckpointEvaluation] = []
    for cp in prep.sampled:
        forecast = forecasts.get(snap_to_weather_cell(cp.lat, cp.lon))
        reading = weather.extract_weather_at_eta(forecast, cp.eta_utc) if forecast else None
        is_stale = forecast.stale if forecast is not None else False
        evaluated_cps.append(
            evaluate_checkpoint(
                cp,
                weather=reading,
                load_weight_lb=load_weight_lb,
                forecast_available=(reading is not None),
                stale=is_stale,
            ),
        )

    cp_tuple = tuple(evaluated_cps)
    metrics = aggregate_route_metrics(
        cp_tuple,
        total_distance_miles=prep.raw_route.distance_miles,
    )
    travel_time_sec = compute_route_travel_time_sec(
        prep.raw_route.driving_time_sec,
        apply_hos_breaks=apply_hos_breaks,
    )
    return UnrankedRoute(
        route_id=prep.raw_route.route_id,
        is_detour_fallback=prep.raw_route.is_detour_fallback,
        label=prep.raw_route.label,
        distance_miles=prep.raw_route.distance_miles,
        travel_time_sec=travel_time_sec,
        arrival_utc=departure_utc + timedelta(seconds=travel_time_sec),
        coordinates_lon_lat=prep.display_coords,
        metrics=metrics,
        checkpoints=cp_tuple,
    )


def _build_debug_telemetry(
    *,
    include_debug: bool,
    route_cache_hit: bool,
    wx_outcome: WeatherBatchOutcome,
) -> DebugTelemetry | None:
    """Build optional ?debug=1 telemetry snapshot for cache verification."""
    if not include_debug:
        return None
    return DebugTelemetry(
        cache_backend="redis" if bool(getattr(settings, "REDIS_URL", "")) else "locmem",
        route_cache_hit=route_cache_hit,
        open_meteo_locations=wx_outcome.open_meteo_locations,
        weather_cache_hits=wx_outcome.cache_hits,
        weather_cache_misses=wx_outcome.cache_misses,
        stale_cells_served=wx_outcome.stale_cells_served,
    )


def analyze_trip(command: AnalyzeTripCommand) -> AnalyzeTripResult:
    """Execute the end-to-end 8-stage weather-aware truck routing pipeline."""
    origin_tz = resolve_timezone(command.origin.lat, command.origin.lon)
    destination_tz = resolve_timezone(command.destination.lat, command.destination.lon)
    departure_utc = parse_origin_departure_to_utc(command.departure_local, origin_tz)

    route_outcome = tomtom.fetch_truck_routes(
        origin=command.origin,
        destination=command.destination,
        departure_utc=departure_utc,
        load_weight_lb=command.load_weight_lb,
    )
    prepared_routes, checkpoint_cells = _prepare_routes(
        route_outcome.routes,
        command,
        departure_utc,
    )
    route_polylines = [raw.points for raw in route_outcome.routes]
    grid_step_deg, grid_cells = generate_corridor_grid(route_polylines)
    wx_outcome = weather.fetch_weather_cells(
        checkpoint_cells=checkpoint_cells,
        heatmap_cells=grid_cells,
    )
    active_forecasts = (
        weather.apply_demo_storm_overlay(
            wx_outcome.forecasts_by_cell,
            route_polylines=route_polylines,
            departure_utc=departure_utc,
            primary_driving_sec=route_outcome.routes[0].driving_time_sec,
        )
        if command.demo_storm_mode
        else wx_outcome.forecasts_by_cell
    )
    ranked_routes = rank_routes(
        [
            _evaluate_single_route(
                prep,
                forecasts=active_forecasts,
                departure_utc=departure_utc,
                load_weight_lb=command.load_weight_lb,
                apply_hos_breaks=command.apply_hos_breaks,
            )
            for prep in prepared_routes
        ],
    )
    stale_used = wx_outcome.stale_cells_served > 0 or any(
        cp.stale for route in ranked_routes for cp in route.checkpoints
    )
    heatmap_payload = build_heatmap_payload(
        departure_utc,
        grid_step_deg=grid_step_deg,
        grid_cells=grid_cells,
        forecasts_by_cell=active_forecasts,
        load_weight_lb=command.load_weight_lb,
        temporarily_unavailable=wx_outcome.heatmap_quota_skipped,
    )
    result = AnalyzeTripResult(
        departure_utc=departure_utc,
        origin_tz=origin_tz,
        destination_tz=destination_tz,
        routes_requested=ROUTES_REQUESTED_COUNT,
        routes_found=len(ranked_routes),
        route_notice=route_outcome.route_notice,
        delay_recommended=is_delay_recommended(ranked_routes),
        hos_applied=command.apply_hos_breaks,
        stale_weather_used=stale_used,
        recommended_route_id=ranked_routes[0].route_id,
        recommendation_reason=build_recommendation_reason(ranked_routes),
        routes=ranked_routes,
        heatmap=heatmap_payload,
        debug=_build_debug_telemetry(
            include_debug=command.include_debug,
            route_cache_hit=route_outcome.cache_hit,
            wx_outcome=wx_outcome,
        ),
    )
    return replace(result, analysis_id=save_analysis_facts(result, command))


def _serialize_checkpoint(cp: CheckpointEvaluation) -> dict[str, object]:
    """Serialize a CheckpointEvaluation to the Section 6 REST contract."""
    return {
        "index": cp.index,
        "mile_marker": round(cp.mile_marker, 2),
        "segment_miles": round(cp.segment_miles, 2),
        "lat": round(cp.lat, 5),
        "lon": round(cp.lon, 5),
        "elapsed_sec": cp.elapsed_sec,
        "eta_utc": _format_utc_iso(cp.eta_utc),
        "local_tz": cp.local_tz,
        "forecast_available": cp.forecast_available,
        "stale": cp.stale,
        "weather": (
            {
                "wind_mph": round(cp.weather.wind_mph, 2),
                "wind_gusts_mph": round(cp.weather.wind_gusts_mph, 2),
                "rain_in_hr": round(cp.weather.rain_in_hr, 2),
                "snow_in_hr": round(cp.weather.snow_in_hr, 2),
            }
            if cp.weather is not None
            else None
        ),
        "risk_level": int(cp.risk_level) if cp.risk_level is not None else None,
        "risk_label": cp.risk_label,
        "trigger_reason": cp.trigger_reason,
        "trigger_metrics": list(cp.trigger_metrics),
    }


def _serialize_route(route: EvaluatedRoute) -> dict[str, object]:
    """Serialize an EvaluatedRoute to the Section 6 REST contract."""
    return {
        "id": route.route_id,
        "rank": route.rank,
        "is_recommended": route.is_recommended,
        "is_detour_fallback": route.is_detour_fallback,
        "label": route.label,
        "distance_miles": round(route.distance_miles, 2),
        "travel_time_sec": route.travel_time_sec,
        "arrival_utc": _format_utc_iso(route.arrival_utc),
        "geometry": {
            "type": "LineString",
            "coordinates": [[lon, lat] for lon, lat in route.coordinates_lon_lat],
        },
        "metrics": {
            "no_travel_miles": round(route.metrics.no_travel_miles, 2),
            "severe_miles": round(route.metrics.severe_miles, 2),
            "high_miles": round(route.metrics.high_miles, 2),
            "moderate_miles": round(route.metrics.moderate_miles, 2),
            "low_miles": round(route.metrics.low_miles, 2),
            # Full precision: the UI picks how many decimals keep the routes distinguishable.
            "avg_risk": route.metrics.avg_risk,
            "forecast_coverage_pct": round(route.metrics.forecast_coverage_pct, 1),
        },
        "checkpoints": [_serialize_checkpoint(cp) for cp in route.checkpoints],
    }


def serialize_trip_result(result: AnalyzeTripResult) -> dict[str, object]:
    """Serialize AnalyzeTripResult into the exact DRF JSON response contract."""
    payload: dict[str, object] = {
        "meta": {
            "departure_utc": _format_utc_iso(result.departure_utc),
            "origin_tz": result.origin_tz,
            "destination_tz": result.destination_tz,
            "routes_requested": result.routes_requested,
            "routes_found": result.routes_found,
            "route_notice": result.route_notice,
            "delay_recommended": result.delay_recommended,
            "hos_applied": result.hos_applied,
            "stale_weather_used": result.stale_weather_used,
            "recommended_route_id": result.recommended_route_id,
            "recommendation_reason": result.recommendation_reason,
            "analysis_id": result.analysis_id,
        },
        "routes": [_serialize_route(route) for route in result.routes],
        "heatmap": {
            "status": result.heatmap.status,
            "base_utc": _format_utc_iso(result.heatmap.base_utc),
            "hours": result.heatmap.hours,
            "grid_step_deg": result.heatmap.grid_step_deg,
            "points": [
                {
                    "lat": round(pt.lat, 2),
                    "lon": round(pt.lon, 2),
                    "risk": list(pt.risk),
                    "wind": [round(v, 2) for v in pt.wind],
                    "rain": [round(v, 2) for v in pt.rain],
                    "snow": [round(v, 2) for v in pt.snow],
                }
                for pt in result.heatmap.points
            ],
        },
    }
    if result.debug is not None:
        payload["debug"] = asdict(result.debug)
    return payload
