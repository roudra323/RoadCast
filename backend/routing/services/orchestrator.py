"""Top-level orchestration coordinating routing, weather, risk scoring, and JSON assembly."""

from __future__ import annotations

from dataclasses import asdict
from datetime import UTC, datetime

from routing.api.exceptions import FeatureNotReadyError
from routing.types import (
    AnalyzeTripCommand,
    AnalyzeTripResult,
    CheckpointEvaluation,
    EvaluatedRoute,
    GeocodeMatch,
)


def _format_utc_iso(value: datetime) -> str:
    """Format an aware datetime as a canonical RFC 3339 UTC timestamp ending in 'Z'."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def geocode_query(query: str) -> tuple[GeocodeMatch, ...]:
    """Resolve an address query via Azure Maps and enrich matches with offline IANA timezones."""
    msg = f"Geocoding adapter is not implemented yet (query_len={len(query)})."
    raise FeatureNotReadyError(msg)


def analyze_trip(command: AnalyzeTripCommand) -> AnalyzeTripResult:
    """Execute the end-to-end 8-stage weather-aware truck routing pipeline."""
    msg = (
        "Trip analysis pipeline is not implemented yet "
        f"(interval_miles={command.interval_miles}, load_weight_lb={command.load_weight_lb})."
    )
    raise FeatureNotReadyError(msg)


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
            "avg_risk": (
                round(route.metrics.avg_risk, 2) if route.metrics.avg_risk is not None else None
            ),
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
