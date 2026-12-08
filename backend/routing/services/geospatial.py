"""Step-scaled Haversine interpolation, FMCSA HOS breaks, 1D midpoints, and RDP simplification."""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Final

from routing.services.timezones import resolve_timezone
from routing.types import IntervalMiles, LatLon, RouteStepBoundary, SampledCheckpoint

EARTH_RADIUS_MILES: Final[float] = 3958.7613
METERS_TO_MILES: Final[float] = 1.0 / 1609.344
DESTINATION_MERGE_THRESHOLD_MILES: Final[float] = 0.5

HOS_BREAK_DRIVE_SEC: Final[int] = 8 * 3600
HOS_BREAK_REST_SEC: Final[int] = 30 * 60
HOS_SHIFT_DRIVE_SEC: Final[int] = 11 * 3600
HOS_SHIFT_RESET_SEC: Final[int] = 10 * 3600

DEFAULT_RDP_TOLERANCE_DEG: Final[float] = 0.0005


def haversine_miles(start: LatLon, end: LatLon) -> float:
    """Compute great-circle Haversine distance in miles between two WGS84 points."""
    lat1 = math.radians(start.lat)
    lon1 = math.radians(start.lon)
    lat2 = math.radians(end.lat)
    lon2 = math.radians(end.lon)

    dlat = lat2 - lat1
    dlon = lon2 - lon1
    sin_half_lat = math.sin(dlat * 0.5)
    sin_half_lon = math.sin(dlon * 0.5)
    a = sin_half_lat * sin_half_lat + math.cos(lat1) * math.cos(lat2) * sin_half_lon * sin_half_lon
    clamped = min(1.0, max(0.0, a))
    return 2.0 * EARTH_RADIUS_MILES * math.asin(math.sqrt(clamped))


def compute_hos_rest_sec(cumulative_driving_sec: float) -> int:
    """Compute solo-driver FMCSA rest seconds (30m after 8h; 10h reset per 11h shift)."""
    drive = max(0.0, cumulative_driving_sec)
    completed_shifts = int(drive // HOS_SHIFT_DRIVE_SEC)
    rem_in_shift = drive - (completed_shifts * HOS_SHIFT_DRIVE_SEC)
    rest = completed_shifts * (HOS_BREAK_REST_SEC + HOS_SHIFT_RESET_SEC)
    if rem_in_shift >= HOS_BREAK_DRIVE_SEC:
        rest += HOS_BREAK_REST_SEC
    return rest


def compute_route_travel_time_sec(base_driving_sec: int, *, apply_hos_breaks: bool) -> int:
    """Return total route elapsed seconds with optional FMCSA HOS rest breaks."""
    clamped = max(0, base_driving_sec)
    if not apply_hos_breaks:
        return clamped
    return clamped + compute_hos_rest_sec(clamped)


def compute_midpoint_segment_miles(mile_markers: Sequence[float]) -> tuple[float, ...]:
    """Partition total route length across checkpoints via 1D midpoints so sums telescope."""
    count = len(mile_markers)
    if count == 0:
        return ()
    if count == 1:
        return (0.0,)

    segments: list[float] = [0.0] * count
    segments[0] = max(0.0, (mile_markers[1] - mile_markers[0]) * 0.5)
    for idx in range(1, count - 1):
        segments[idx] = max(0.0, (mile_markers[idx + 1] - mile_markers[idx - 1]) * 0.5)
    segments[count - 1] = max(0.0, (mile_markers[count - 1] - mile_markers[count - 2]) * 0.5)
    return tuple(segments)


def _normalize_step_anchors(
    num_points: int,
    *,
    total_distance_miles: float,
    total_travel_time_sec: float,
    step_boundaries: Sequence[RouteStepBoundary],
) -> list[tuple[int, float, float]]:
    """Build monotonic (point_index, offset_miles, elapsed_drive_sec) anchors across a polyline."""
    total_miles = max(0.0, total_distance_miles)
    total_sec = max(0.0, total_travel_time_sec)
    anchors: list[tuple[int, float, float]] = [(0, 0.0, 0.0)]
    last_idx, last_miles, last_sec = 0, 0.0, 0.0

    for step in step_boundaries:
        if step.point_index <= last_idx or step.point_index >= num_points - 1:
            continue
        miles = min(total_miles, max(last_miles, step.route_offset_meters * METERS_TO_MILES))
        sec = min(total_sec, max(last_sec, step.travel_time_sec))
        anchors.append((step.point_index, miles, sec))
        last_idx, last_miles, last_sec = step.point_index, miles, sec

    anchors.append((num_points - 1, total_miles, total_sec))
    return anchors


def build_scaled_edges(
    points: Sequence[LatLon],
    *,
    total_distance_miles: float,
    total_travel_time_sec: float,
    step_boundaries: Sequence[RouteStepBoundary] = (),
) -> tuple[tuple[float, float], ...]:
    """Scale each step's raw Haversine edges to match reported step length and driving duration."""
    if len(points) < 2:
        return ()

    raw_edges = [haversine_miles(points[i], points[i + 1]) for i in range(len(points) - 1)]
    anchors = _normalize_step_anchors(
        len(points),
        total_distance_miles=total_distance_miles,
        total_travel_time_sec=total_travel_time_sec,
        step_boundaries=step_boundaries,
    )

    scaled: list[tuple[float, float]] = []
    for anchor_idx in range(len(anchors) - 1):
        i0, miles0, sec0 = anchors[anchor_idx]
        i1, miles1, sec1 = anchors[anchor_idx + 1]
        step_miles = max(0.0, miles1 - miles0)
        step_sec = max(0.0, sec1 - sec0)
        raw_sum = sum(raw_edges[i0:i1])
        edge_count = i1 - i0

        for edge_idx in range(i0, i1):
            frac = (raw_edges[edge_idx] / raw_sum) if raw_sum > 0.0 else (1.0 / edge_count)
            scaled.append((step_miles * frac, step_sec * frac))

    return tuple(scaled)


def _interpolate_edge_samples(
    points: Sequence[LatLon],
    scaled_edges: Sequence[tuple[float, float]],
    *,
    total_distance_miles: float,
    total_travel_time_sec: float,
    interval_miles: IntervalMiles,
) -> list[tuple[float, float, float, float]]:
    """Walk scaled edges and emit (mile_marker, lat, lon, drive_sec) at exact intervals."""
    samples: list[tuple[float, float, float, float]] = [(0.0, points[0].lat, points[0].lon, 0.0)]
    if len(points) < 2 or total_distance_miles <= 0.0:
        return samples

    stop_target = total_distance_miles - DESTINATION_MERGE_THRESHOLD_MILES
    next_target = float(interval_miles)
    cum_miles = 0.0
    cum_sec = 0.0

    for idx, (edge_miles, edge_sec) in enumerate(scaled_edges):
        prev_miles = cum_miles
        cum_miles += edge_miles
        prev_sec = cum_sec
        cum_sec += edge_sec
        p0, p1 = points[idx], points[idx + 1]

        while next_target < stop_target and cum_miles >= next_target and edge_miles > 0.0:
            frac = min(1.0, max(0.0, (next_target - prev_miles) / edge_miles))
            lat = p0.lat + frac * (p1.lat - p0.lat)
            lon = p0.lon + frac * (p1.lon - p0.lon)
            drive_sec = prev_sec + frac * edge_sec
            samples.append((next_target, lat, lon, drive_sec))
            next_target += float(interval_miles)

    samples.append((total_distance_miles, points[-1].lat, points[-1].lon, total_travel_time_sec))
    return samples


def sample_route_checkpoints(
    points: Sequence[LatLon],
    *,
    total_distance_miles: float,
    total_travel_time_sec: float,
    interval_miles: IntervalMiles,
    departure_utc: datetime,
    apply_hos_breaks: bool = False,
    step_boundaries: Sequence[RouteStepBoundary] = (),
) -> tuple[SampledCheckpoint, ...]:
    """Sample checkpoints along a full-detail polyline with scaled ETAs, HOS, and timezones."""
    if not points:
        return ()

    depart_utc = departure_utc.astimezone(UTC)
    scaled_edges = build_scaled_edges(
        points,
        total_distance_miles=total_distance_miles,
        total_travel_time_sec=total_travel_time_sec,
        step_boundaries=step_boundaries,
    )
    raw_samples = _interpolate_edge_samples(
        points,
        scaled_edges,
        total_distance_miles=total_distance_miles,
        total_travel_time_sec=total_travel_time_sec,
        interval_miles=interval_miles,
    )
    segments = compute_midpoint_segment_miles([item[0] for item in raw_samples])

    checkpoints: list[SampledCheckpoint] = []
    for idx, ((mile_marker, lat, lon, drive_sec_f), seg_miles) in enumerate(
        zip(raw_samples, segments, strict=True)
    ):
        driving_sec = round(drive_sec_f)
        elapsed_sec = driving_sec + (compute_hos_rest_sec(drive_sec_f) if apply_hos_breaks else 0)
        checkpoints.append(
            SampledCheckpoint(
                index=idx,
                mile_marker=mile_marker,
                segment_miles=seg_miles,
                lat=lat,
                lon=lon,
                driving_sec=driving_sec,
                elapsed_sec=elapsed_sec,
                eta_utc=depart_utc + timedelta(seconds=elapsed_sec),
                local_tz=resolve_timezone(lat=lat, lon=lon),
            )
        )
    return tuple(checkpoints)


def _perpendicular_distance_deg(point: LatLon, line_start: LatLon, line_end: LatLon) -> float:
    """Compute planar Euclidean distance in degrees from point to segment (start, end)."""
    dx = line_end.lon - line_start.lon
    dy = line_end.lat - line_start.lat
    denom = math.hypot(dx, dy)
    if denom == 0.0:
        return math.hypot(point.lon - line_start.lon, point.lat - line_start.lat)
    area_twice = abs(
        dy * point.lon
        - dx * point.lat
        + line_end.lon * line_start.lat
        - line_end.lat * line_start.lon
    )
    return area_twice / denom


def simplify_polyline_rdp(
    points: Sequence[LatLon],
    *,
    tolerance_deg: float = DEFAULT_RDP_TOLERANCE_DEG,
) -> tuple[tuple[float, float], ...]:
    """Iterative Ramer-Douglas-Peucker simplification returning rounded (lon, lat) pairs."""
    count = len(points)
    if count == 0:
        return ()
    if count <= 2:
        return tuple((round(pt.lon, 5), round(pt.lat, 5)) for pt in points)

    keep = [False] * count
    keep[0] = True
    keep[count - 1] = True
    stack: list[tuple[int, int]] = [(0, count - 1)]

    while stack:
        start_idx, end_idx = stack.pop()
        if end_idx - start_idx <= 1:
            continue
        start_pt, end_pt = points[start_idx], points[end_idx]
        max_dist = -1.0
        max_idx = -1
        for idx in range(start_idx + 1, end_idx):
            dist = _perpendicular_distance_deg(points[idx], start_pt, end_pt)
            if dist > max_dist:
                max_dist = dist
                max_idx = idx
        if max_dist > tolerance_deg and max_idx != -1:
            keep[max_idx] = True
            stack.append((start_idx, max_idx))
            stack.append((max_idx, end_idx))

    return tuple(
        (round(pt.lon, 5), round(pt.lat, 5)) for pt, flag in zip(points, keep, strict=True) if flag
    )
