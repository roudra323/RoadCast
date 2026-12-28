"""TomTom Routing v1 commercial truck client, exact-weight caching, and detour fallback."""

from __future__ import annotations

import logging
import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.api.exceptions import (
    NO_ROUTE_FOUND,
    ROUTING_UNAVAILABLE,
    DomainError,
    UpstreamRateLimitError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)
from routing.services import tomtom as _tomtom
from routing.services.geospatial import haversine_miles
from routing.services.heatmap import downsample_route_anchors
from routing.services.timezones import clamp_outbound_departure_utc, floor_to_utc_hour
from routing.types import (
    LatLon,
    LocationInput,
    RawTomTomRoute,
    RouteFetchOutcome,
    RouteStepBoundary,
)

logger = logging.getLogger(__name__)

TOMTOM_ROUTING_BASE_URL: Final[str] = "https://api.tomtom.com/routing/1/calculateRoute"
LB_TO_KG: Final[float] = 0.453592
METERS_TO_MILES: Final[float] = 1.0 / 1609.344
PRIMARY_MAX_ALTERNATIVES: Final[str] = "2"
MAX_ROUTES: Final[int] = 3
DETOUR_MAX_TIME_RATIO: Final[float] = 1.35
DETOUR_MAX_OVERLAP_RATIO: Final[float] = 0.70
PRIMARY_DEDUPE_OVERLAP_RATIO: Final[float] = 0.90
OVERLAP_PROXIMITY_MILES: Final[float] = 10.0
MIN_DETOUR_SPAN_MILES: Final[float] = 30.0
CARDINAL_SUFFIXES: Final[frozenset[str]] = frozenset(
    {"N", "S", "E", "W", "NORTH", "SOUTH", "EAST", "WEST"},
)
DETOURS_UNCHECKED: Final[str] = (
    "Some routes couldn't be checked just now. Analyze again in a minute to look for more."
)
ROUTE_SLOTS: Final[tuple[tuple[str, str], ...]] = (
    ("route-a", "Route A"),
    ("route-b", "Route B"),
    ("route-c", "Route C"),
)


@dataclass(frozen=True, slots=True)
class _ParsedCandidate:
    """Intermediate parsed TomTom route candidate before slot labeling and notice generation."""

    distance_miles: float
    driving_time_sec: int
    points: tuple[LatLon, ...]
    step_boundaries: tuple[RouteStepBoundary, ...]
    highways: tuple[str, ...]
    is_detour_fallback: bool = False


@dataclass(frozen=True, slots=True)
class _CachedRoutesEntry:
    """Picklable route cache payload preserving normalized corridors and route notices."""

    routes: tuple[RawTomTomRoute, ...]
    route_notice: str | None


def compute_gross_weight_kg(load_weight_lb: int) -> int:
    """Convert tare + cargo load weight (lb) into rounded gross truck weight (kg)."""
    tare_lb = int(getattr(settings, "TRUCK_TARE_WEIGHT_LB", 35_000))
    return round((tare_lb + max(0, load_weight_lb)) * LB_TO_KG)


def _route_cache_key(
    origin: LocationInput,
    destination: LocationInput,
    departure_utc: datetime,
    gross_weight_kg: int,
) -> str:
    """Build exact-weight route cache key rounded to 0.001 deg and floored departure UTC hour."""
    o_lat = round(origin.lat, 3) + 0.0
    o_lon = round(origin.lon, 3) + 0.0
    d_lat = round(destination.lat, 3) + 0.0
    d_lon = round(destination.lon, 3) + 0.0
    depart_hour = floor_to_utc_hour(departure_utc).strftime("%Y%m%d%H")
    return (
        f"route:v1:{o_lat:.3f}:{o_lon:.3f}:{d_lat:.3f}:{d_lon:.3f}:{depart_hour}:{gross_weight_kg}"
    )


def _request_tomtom_routes(
    coords_path: str,
    *,
    api_key: str,
    depart_at_iso: str,
    gross_weight_kg: int,
    max_alternatives: str,
) -> object:
    """Execute bounded TomTom calculateRoute call without exposing API credentials in errors."""
    url = f"{TOMTOM_ROUTING_BASE_URL}/{coords_path}/json"
    timeout = httpx.Timeout(
        connect=float(getattr(settings, "HTTP_CONNECT_TIMEOUT_SEC", 5.0)),
        read=float(getattr(settings, "HTTP_READ_TIMEOUT_SEC", 25.0)),
        write=5.0,
        pool=5.0,
    )
    params = {
        "key": api_key,
        "travelMode": "truck",
        "vehicleCommercial": "true",
        "vehicleWeight": str(gross_weight_kg),
        "maxAlternatives": max_alternatives,
        "instructionsType": "text",
        "departAt": depart_at_iso,
    }
    try:
        with httpx.Client(timeout=timeout) as client:
            response = client.get(url, params=params)
    except httpx.TimeoutException:
        msg = "Truck routing request timed out."
        raise UpstreamTimeoutError(msg, code=ROUTING_UNAVAILABLE) from None
    except httpx.HTTPError:
        msg = "Unable to reach truck routing provider."
        raise UpstreamServiceError(msg, code=ROUTING_UNAVAILABLE) from None

    if response.status_code == 429:
        msg = "Truck routing rate limit reached."
        raise UpstreamRateLimitError(msg)
    if response.status_code == 400:
        msg = "No viable truck-legal route could be calculated between these locations."
        raise UpstreamServiceError(msg, code=NO_ROUTE_FOUND)
    if response.status_code != 200:
        msg = f"Truck routing failed with HTTP {response.status_code}."
        raise UpstreamServiceError(msg, code=ROUTING_UNAVAILABLE)

    try:
        return response.json()
    except ValueError:
        msg = "Invalid JSON from truck routing provider."
        raise UpstreamServiceError(msg, code=ROUTING_UNAVAILABLE) from None


def _extract_points_from_legs(legs: Sequence[object]) -> tuple[LatLon, ...]:
    """Concatenate route leg vertices while deduplicating shared via-waypoint boundaries."""
    points: list[LatLon] = []
    for leg_idx, leg in enumerate(legs):
        if not isinstance(leg, dict):
            continue
        raw_pts = leg.get("points")
        if not isinstance(raw_pts, list):
            continue
        for pt_idx, raw_pt in enumerate(raw_pts):
            if not isinstance(raw_pt, dict):
                continue
            lat = _tomtom.coerce_coord(raw_pt.get("latitude"))
            lon = _tomtom.coerce_coord(raw_pt.get("longitude"))
            if lat is None or lon is None:
                continue
            vertex = LatLon(lat=lat, lon=lon)
            if leg_idx > 0 and pt_idx == 0 and points and points[-1] == vertex:
                continue
            points.append(vertex)
    return tuple(points)


def _normalize_highway_token(raw_token: str) -> str:
    """Normalize TomTom road numbers by stripping trailing cardinal direction tokens."""
    parts = raw_token.strip().split()
    if len(parts) >= 2 and parts[-1].upper() in CARDINAL_SUFFIXES:
        return " ".join(parts[:-1])
    return raw_token.strip()


def _select_top_highways(
    distance_by_road: dict[str, float],
    first_seen_order: dict[str, int],
) -> tuple[str, ...]:
    """Pick up to two primary highways weighted by distance and ordered along the drive."""
    if not distance_by_road:
        return ()
    major = [
        road
        for road, dist_m in distance_by_road.items()
        if dist_m >= 5_000.0 and (road.startswith("I-") or road.startswith("US-"))
    ]
    pool = major if major else list(distance_by_road)
    top = sorted(pool, key=lambda r: distance_by_road[r], reverse=True)[:2]
    top.sort(key=lambda r: first_seen_order[r])
    return tuple(top)


def _extract_guidance(
    guidance: object,
    total_length_m: float,
) -> tuple[tuple[RouteStepBoundary, ...], tuple[str, ...]]:
    """Parse guidance step boundaries and top highway numbers from TomTom instructions."""
    if not isinstance(guidance, dict):
        return (), ()
    raw_instructions = guidance.get("instructions")
    if not isinstance(raw_instructions, list):
        return (), ()

    boundaries: list[RouteStepBoundary] = []
    parsed_roads: list[tuple[float, str]] = []
    for item in raw_instructions:
        if not isinstance(item, dict):
            continue
        pt_idx = _tomtom.coerce_coord(item.get("pointIndex"))
        offset_m = _tomtom.coerce_coord(item.get("routeOffsetInMeters"))
        travel_sec = _tomtom.coerce_coord(item.get("travelTimeInSeconds"))
        if pt_idx is None or offset_m is None or travel_sec is None:
            continue
        boundaries.append(
            RouteStepBoundary(
                point_index=int(pt_idx),
                route_offset_meters=offset_m,
                travel_time_sec=travel_sec,
            ),
        )
        road_numbers = item.get("roadNumbers")
        if isinstance(road_numbers, list) and road_numbers and isinstance(road_numbers[0], str):
            norm = _normalize_highway_token(road_numbers[0])
            if norm:
                parsed_roads.append((offset_m, norm))

    distance_by_road: dict[str, float] = {}
    first_seen: dict[str, int] = {}
    for idx, (offset_m, road) in enumerate(parsed_roads):
        next_offset = parsed_roads[idx + 1][0] if idx + 1 < len(parsed_roads) else total_length_m
        distance_by_road[road] = distance_by_road.get(road, 0.0) + max(0.0, next_offset - offset_m)
        first_seen.setdefault(road, idx)

    return tuple(boundaries), _select_top_highways(distance_by_road, first_seen)


def _parse_candidate(item: object) -> _ParsedCandidate | None:
    """Parse one TomTom route entry into normalized geometry, boundaries, and highway tags."""
    if not isinstance(item, dict):
        return None
    summary = item.get("summary")
    legs = item.get("legs")
    if not isinstance(summary, dict) or not isinstance(legs, list):
        return None

    length_m = _tomtom.coerce_coord(summary.get("lengthInMeters"))
    travel_sec = _tomtom.coerce_coord(summary.get("travelTimeInSeconds"))
    if length_m is None or length_m <= 0.0 or travel_sec is None or travel_sec < 0.0:
        return None

    points = _extract_points_from_legs(legs)
    if len(points) < 2:
        return None

    boundaries, highways = _extract_guidance(item.get("guidance"), length_m)
    return _ParsedCandidate(
        distance_miles=length_m * METERS_TO_MILES,
        driving_time_sec=max(0, round(travel_sec)),
        points=points,
        step_boundaries=boundaries,
        highways=highways,
    )


def _parse_candidates(payload: object) -> list[_ParsedCandidate]:
    """Validate TomTom calculateRoute JSON payload and parse all returned routes."""
    if not isinstance(payload, dict):
        msg = "Unexpected response structure from truck routing provider."
        raise UpstreamServiceError(msg, code=ROUTING_UNAVAILABLE)
    raw_routes = payload.get("routes")
    if not isinstance(raw_routes, list) or not raw_routes:
        msg = "No truck routes returned by routing provider."
        raise UpstreamServiceError(msg, code=NO_ROUTE_FOUND)

    candidates = [cand for item in raw_routes if (cand := _parse_candidate(item)) is not None]
    if not candidates:
        msg = "The routing provider could not build a usable truck route between these locations."
        raise UpstreamServiceError(msg, code=NO_ROUTE_FOUND)
    return candidates


def _corridor_overlap_ratio(
    candidate_pts: Sequence[LatLon],
    existing_pts: Sequence[LatLon],
) -> float:
    """Compute fraction of interior candidate anchors within 10 miles of an existing route."""
    raw_cand = downsample_route_anchors(candidate_pts, spacing_miles=15.0)
    raw_exist = downsample_route_anchors(existing_pts, spacing_miles=15.0)
    if not raw_cand or not raw_exist:
        return 0.0
    cand_anchors = raw_cand[1:-1] if len(raw_cand) >= 4 else raw_cand
    matched = sum(
        1
        for pt in cand_anchors
        if any(haversine_miles(pt, ex) <= OVERLAP_PROXIMITY_MILES for ex in raw_exist)
    )
    return matched / len(cand_anchors)


def _dedupe_primary_candidates(candidates: Sequence[_ParsedCandidate]) -> list[_ParsedCandidate]:
    """Filter near-duplicate routes returned directly by TomTom maxAlternatives."""
    kept: list[_ParsedCandidate] = []
    for cand in candidates:
        is_duplicate = any(
            _corridor_overlap_ratio(cand.points, existing.points) >= PRIMARY_DEDUPE_OVERLAP_RATIO
            and (
                abs(cand.distance_miles - existing.distance_miles)
                / max(existing.distance_miles, 1.0)
            )
            <= 0.02
            for existing in kept
        )
        if not is_duplicate:
            kept.append(cand)
        if len(kept) >= MAX_ROUTES:
            break
    return kept


def _compute_detour_waypoints(
    origin: LocationInput,
    destination: LocationInput,
    existing: Sequence[_ParsedCandidate],
) -> tuple[LatLon, ...]:
    """Compute up to two perpendicular midpoint via-waypoints ordered away from Route B."""
    mid_lat = (origin.lat + destination.lat) * 0.5
    mid_lon = (origin.lon + destination.lon) * 0.5
    cos_mid = max(0.2, abs(math.cos(math.radians(mid_lat))))
    d_lat = destination.lat - origin.lat
    d_lon_scaled = (destination.lon - origin.lon) * cos_mid
    span_deg = math.hypot(d_lat, d_lon_scaled)
    if span_deg <= 0.0:
        return ()

    offset_deg = min(2.2, max(0.25, 0.18 * span_deg))
    perp_lat = -d_lon_scaled / span_deg
    perp_lon = (d_lat / span_deg) / cos_mid

    via_a = LatLon(
        lat=max(-85.0, min(85.0, mid_lat + offset_deg * perp_lat)),
        lon=max(-179.9, min(179.9, mid_lon + offset_deg * perp_lon)),
    )
    via_b = LatLon(
        lat=max(-85.0, min(85.0, mid_lat - offset_deg * perp_lat)),
        lon=max(-179.9, min(179.9, mid_lon - offset_deg * perp_lon)),
    )
    if len(existing) >= 2:
        alt_anchors = downsample_route_anchors(existing[1].points, spacing_miles=15.0)
        dist_a = min(haversine_miles(via_a, pt) for pt in alt_anchors)
        dist_b = min(haversine_miles(via_b, pt) for pt in alt_anchors)
        return (via_a, via_b) if dist_a >= dist_b else (via_b, via_a)
    return (via_a, via_b)


def _try_detour_waypoint(
    origin: LocationInput,
    destination: LocationInput,
    via: LatLon,
    *,
    api_key: str,
    depart_at_iso: str,
    gross_weight_kg: int,
) -> _ParsedCandidate | None:
    """Ask TomTom for a route through one side point; None when no such route exists.

    A timeout, rate limit or outage is raised: it says nothing about whether the route exists.
    """
    coords_path = (
        f"{origin.lat:.5f},{origin.lon:.5f}:"
        f"{via.lat:.5f},{via.lon:.5f}:"
        f"{destination.lat:.5f},{destination.lon:.5f}"
    )
    try:
        payload = _request_tomtom_routes(
            coords_path,
            api_key=api_key,
            depart_at_iso=depart_at_iso,
            gross_weight_kg=gross_weight_kg,
            max_alternatives="0",
        )
        candidates = _parse_candidates(payload)
    except DomainError as exc:
        if exc.error_code == NO_ROUTE_FOUND:
            return None
        raise
    best = candidates[0]
    return _ParsedCandidate(
        distance_miles=best.distance_miles,
        driving_time_sec=best.driving_time_sec,
        points=best.points,
        step_boundaries=best.step_boundaries,
        highways=best.highways,
        is_detour_fallback=True,
    )


def _collect_detour_candidates(
    origin: LocationInput,
    destination: LocationInput,
    candidates: list[_ParsedCandidate],
    *,
    api_key: str,
    depart_at_iso: str,
    gross_weight_kg: int,
) -> tuple[list[_ParsedCandidate], bool]:
    """Try up to two side detours when TomTom returns fewer than three routes.

    Returns the routes, and whether every detour that was needed could be checked.
    """
    direct_miles = haversine_miles(
        LatLon(lat=origin.lat, lon=origin.lon),
        LatLon(lat=destination.lat, lon=destination.lon),
    )
    if len(candidates) >= MAX_ROUTES or direct_miles < MIN_DETOUR_SPAN_MILES:
        return candidates, True

    fastest_sec = min(cand.driving_time_sec for cand in candidates)
    max_allowed_sec = fastest_sec * DETOUR_MAX_TIME_RATIO if fastest_sec > 0 else float("inf")
    waypoints = _compute_detour_waypoints(origin, destination, candidates)

    all_checked = True
    for via in waypoints:
        try:
            detour = _try_detour_waypoint(
                origin,
                destination,
                via,
                api_key=api_key,
                depart_at_iso=depart_at_iso,
                gross_weight_kg=gross_weight_kg,
            )
        except DomainError as exc:
            logger.warning("Detour lookup failed (%s)", exc.error_code)
            all_checked = False
            continue
        if detour is None or detour.driving_time_sec > max_allowed_sec:
            continue
        if any(
            _corridor_overlap_ratio(detour.points, existing.points) >= DETOUR_MAX_OVERLAP_RATIO
            for existing in candidates
        ):
            continue
        candidates.append(detour)
        if len(candidates) >= MAX_ROUTES:
            return candidates, True
    return candidates, all_checked


def _format_route_label(
    slot_name: str,
    highways: tuple[str, ...],
    *,
    is_detour_fallback: bool,
    is_primary: bool,
) -> str:
    """Format a concise corridor label incorporating major highways and detour fallback badge."""
    if highways and is_detour_fallback:
        return f"{slot_name} (Alternative via {' & '.join(highways)})"
    if highways:
        return f"{slot_name} (via {' & '.join(highways)})"
    if is_detour_fallback:
        return f"{slot_name} (Alternative Corridor)"
    if is_primary:
        return f"{slot_name} (Primary Corridor)"
    return slot_name


def _finalize_routes(
    candidates: Sequence[_ParsedCandidate],
) -> tuple[tuple[RawTomTomRoute, ...], str | None]:
    """Attach stable route IDs/labels and add a note when there are fewer than three."""
    routes: list[RawTomTomRoute] = []
    for idx, cand in enumerate(candidates[:MAX_ROUTES]):
        route_id, slot_name = ROUTE_SLOTS[idx]
        label = _format_route_label(
            slot_name,
            cand.highways,
            is_detour_fallback=cand.is_detour_fallback,
            is_primary=(idx == 0),
        )
        routes.append(
            RawTomTomRoute(
                route_id=route_id,
                label=label,
                is_detour_fallback=cand.is_detour_fallback,
                distance_miles=cand.distance_miles,
                driving_time_sec=cand.driving_time_sec,
                points=cand.points,
                step_boundaries=cand.step_boundaries,
            ),
        )

    notice: str | None = None
    if len(routes) < MAX_ROUTES:
        plural = "s" if len(routes) != 1 else ""
        notice = f"Only {len(routes)} different truck route{plural} found between these places."
    return tuple(routes), notice


def fetch_truck_routes(
    *,
    origin: LocationInput,
    destination: LocationInput,
    departure_utc: datetime,
    load_weight_lb: int,
) -> RouteFetchOutcome:
    """Fetch up to 3 truck-legal routes with exact gross-weight caching and detour fallback."""
    gross_weight_kg = compute_gross_weight_kg(load_weight_lb)
    cache_key = _route_cache_key(origin, destination, departure_utc, gross_weight_kg)
    cached = cache.get(cache_key)
    if isinstance(cached, _CachedRoutesEntry):
        return RouteFetchOutcome(
            routes=cached.routes,
            route_notice=cached.route_notice,
            cache_hit=True,
        )

    api_key = _tomtom.get_tomtom_api_key()
    outbound_utc = clamp_outbound_departure_utc(departure_utc)
    depart_at_iso = outbound_utc.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    coords_path = f"{origin.lat:.5f},{origin.lon:.5f}:{destination.lat:.5f},{destination.lon:.5f}"
    payload = _request_tomtom_routes(
        coords_path,
        api_key=api_key,
        depart_at_iso=depart_at_iso,
        gross_weight_kg=gross_weight_kg,
        max_alternatives=PRIMARY_MAX_ALTERNATIVES,
    )
    candidates = _dedupe_primary_candidates(_parse_candidates(payload))
    candidates, all_checked = _collect_detour_candidates(
        origin,
        destination,
        candidates,
        api_key=api_key,
        depart_at_iso=depart_at_iso,
        gross_weight_kg=gross_weight_kg,
    )
    routes, route_notice = _finalize_routes(candidates)
    if not all_checked:
        # Not cached, so the next analysis can look for the missing routes.
        return RouteFetchOutcome(routes=routes, route_notice=DETOURS_UNCHECKED, cache_hit=False)

    ttl_sec = int(getattr(settings, "ROUTE_CACHE_TTL_SEC", 1800))
    cache.set(
        cache_key,
        _CachedRoutesEntry(routes=routes, route_notice=route_notice),
        timeout=ttl_sec,
    )
    return RouteFetchOutcome(routes=routes, route_notice=route_notice, cache_hit=False)
