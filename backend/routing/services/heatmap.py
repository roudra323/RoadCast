"""0.1-degree aligned corridor grid generation and 49-hour weather tensor slicing."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Final

from routing.services.geospatial import haversine_miles
from routing.services.risk_engine import score_heatmap_series
from routing.services.timezones import floor_to_utc_hour
from routing.types import (
    HeatmapPayload,
    HeatmapPointSeries,
    HeatmapStatus,
    HourlyCellForecast,
    LatLon,
)

DEFAULT_ANCHOR_SPACING_MILES: Final[float] = 15.0
SHORT_TRIP_THRESHOLD_MILES: Final[float] = 250.0
CANDIDATE_GRID_STEPS_DEG: Final[tuple[float, ...]] = (0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0)
HEATMAP_HOURS_COUNT: Final[int] = 49
SECONDS_PER_HOUR: Final[int] = 3600


def snap_to_weather_cell(lat: float, lon: float) -> tuple[float, float]:
    """Snap geographic coordinates to an exact 0.1-deg spatial cell without -0.0 artifacts."""
    return round(lat, 1) + 0.0, round(lon, 1) + 0.0


def downsample_route_anchors(
    points: Sequence[LatLon],
    *,
    spacing_miles: float = DEFAULT_ANCHOR_SPACING_MILES,
) -> tuple[LatLon, ...]:
    """Downsample a polyline into anchor points spaced roughly every `spacing_miles`."""
    if not points:
        return ()
    if len(points) == 1:
        return (points[0],)

    anchors: list[LatLon] = [points[0]]
    accum_miles = 0.0
    for idx in range(len(points) - 1):
        accum_miles += haversine_miles(points[idx], points[idx + 1])
        if accum_miles >= spacing_miles:
            anchors.append(points[idx + 1])
            accum_miles = 0.0

    if anchors[-1] != points[-1]:
        anchors.append(points[-1])
    return tuple(anchors)


def _polyline_length_miles(points: Sequence[LatLon]) -> float:
    """Compute cumulative Haversine distance along a polyline in miles."""
    return sum(haversine_miles(points[i], points[i + 1]) for i in range(len(points) - 1))


def _filter_corridor_points(
    anchors: Sequence[LatLon],
    *,
    min_lat_tenths: int,
    max_lat_tenths: int,
    min_lon_tenths: int,
    max_lon_tenths: int,
    step_tenths: int,
    buffer_miles: float,
) -> tuple[tuple[float, float], ...]:
    """Enumerate 0.1-deg-aligned points inside `buffer_miles` of at least one anchor."""
    lat_pad_deg = buffer_miles / 69.0
    cells: list[tuple[float, float]] = []

    for lat_t in range(min_lat_tenths, max_lat_tenths + 1, step_tenths):
        lat = round(lat_t / 10.0, 1) + 0.0
        cos_lat = max(0.15, abs(math.cos(math.radians(lat))))
        lon_pad_deg = buffer_miles / (69.0 * cos_lat)
        candidate_anchors = [
            anc for anc in anchors if abs(anc.lat - lat) <= lat_pad_deg and abs(anc.lon) <= 180.0
        ]
        if not candidate_anchors:
            continue

        for lon_t in range(min_lon_tenths, max_lon_tenths + 1, step_tenths):
            lon = round(lon_t / 10.0, 1) + 0.0
            pt = LatLon(lat=lat, lon=lon)
            if any(
                abs(anc.lon - lon) <= lon_pad_deg and haversine_miles(pt, anc) <= buffer_miles
                for anc in candidate_anchors
            ):
                cells.append((lat, lon))

    return tuple(cells)


def generate_corridor_grid(
    route_polylines: Sequence[Sequence[LatLon]],
    *,
    target_max_points: int = 110,
) -> tuple[float, tuple[tuple[float, float], ...]]:
    """Generate a 0.1-deg aligned corridor grid keeping point count within `target_max_points`."""
    non_empty = [poly for poly in route_polylines if poly]
    if not non_empty:
        return 0.4, ()

    anchors = tuple(pt for poly in non_empty for pt in downsample_route_anchors(poly))
    max_trip_miles = max(_polyline_length_miles(poly) for poly in non_empty)
    buffer_miles = 30.0 if max_trip_miles < SHORT_TRIP_THRESHOLD_MILES else 35.0
    min_step = 0.2 if max_trip_miles < SHORT_TRIP_THRESHOLD_MILES else 0.3

    lat_pad = buffer_miles / 69.0
    min_lat = max(-89.9, min(pt.lat for pt in anchors) - lat_pad)
    max_lat = min(89.9, max(pt.lat for pt in anchors) + lat_pad)
    mid_cos = max(0.15, abs(math.cos(math.radians((min_lat + max_lat) * 0.5))))
    lon_pad = buffer_miles / (69.0 * mid_cos)
    min_lon = max(-179.9, min(pt.lon for pt in anchors) - lon_pad)
    max_lon = min(179.9, max(pt.lon for pt in anchors) + lon_pad)

    min_lat_t = math.floor(min_lat * 10.0)
    max_lat_t = math.ceil(max_lat * 10.0)
    min_lon_t = math.floor(min_lon * 10.0)
    max_lon_t = math.ceil(max_lon * 10.0)

    steps = tuple(s for s in CANDIDATE_GRID_STEPS_DEG if s >= min_step) or (
        CANDIDATE_GRID_STEPS_DEG[-1],
    )
    chosen_step = steps[-1]
    chosen_cells: tuple[tuple[float, float], ...] = ()

    for step_deg in steps:
        step_t = max(1, round(step_deg * 10.0))
        cells = _filter_corridor_points(
            anchors,
            min_lat_tenths=min_lat_t,
            max_lat_tenths=max_lat_t,
            min_lon_tenths=min_lon_t,
            max_lon_tenths=max_lon_t,
            step_tenths=step_t,
            buffer_miles=buffer_miles,
        )
        chosen_step, chosen_cells = step_deg, cells
        if len(cells) <= target_max_points:
            break

    return chosen_step, chosen_cells


def _slice_cell_series(
    cell: tuple[float, float],
    forecast: HourlyCellForecast,
    *,
    base_unix: int,
    hours: int,
    load_weight_lb: int,
) -> HeatmapPointSeries | None:
    """Slice 49 hourly weather values from `forecast` and precompute RiskTier integers."""
    if not forecast.times_unix or forecast.times_unix[-1] < base_unix:
        return None

    index_by_ts = {ts: idx for idx, ts in enumerate(forecast.times_unix)}
    last_idx = len(forecast.times_unix) - 1
    first_ts = forecast.times_unix[0]

    wind_vals: list[float] = []
    rain_vals: list[float] = []
    snow_vals: list[float] = []
    for hour_offset in range(hours):
        target_ts = base_unix + hour_offset * SECONDS_PER_HOUR
        idx = index_by_ts.get(target_ts)
        if idx is None:
            idx = 0 if target_ts < first_ts else last_idx
        wind_vals.append(round(forecast.wind_mph[idx], 2))
        rain_vals.append(round(forecast.rain_in_hr[idx], 2))
        snow_vals.append(round(forecast.snow_in_hr[idx], 2))

    risk_scores = score_heatmap_series(
        wind_vals,
        rain_vals,
        snow_vals,
        load_weight_lb=load_weight_lb,
    )
    lat_c, lon_c = snap_to_weather_cell(cell[0], cell[1])
    return HeatmapPointSeries(
        lat=lat_c,
        lon=lon_c,
        risk=risk_scores,
        wind=tuple(wind_vals),
        rain=tuple(rain_vals),
        snow=tuple(snow_vals),
    )


def build_heatmap_payload(
    departure_utc: datetime,
    *,
    grid_step_deg: float,
    grid_cells: Sequence[tuple[float, float]],
    forecasts_by_cell: Mapping[tuple[float, float], HourlyCellForecast],
    load_weight_lb: int,
    hours: int = HEATMAP_HOURS_COUNT,
    temporarily_unavailable: bool = False,
) -> HeatmapPayload:
    """Assemble the 0-48h corridor weather tensor anchored at floored departure UTC hour."""
    base_utc = floor_to_utc_hour(departure_utc)
    if temporarily_unavailable:
        return HeatmapPayload(
            status="temporarily_unavailable",
            base_utc=base_utc,
            hours=hours,
            grid_step_deg=grid_step_deg,
            points=(),
        )

    base_unix = int(base_utc.timestamp())
    points: list[HeatmapPointSeries] = []
    for cell in grid_cells:
        forecast = forecasts_by_cell.get(snap_to_weather_cell(cell[0], cell[1]))
        if forecast is None:
            continue
        series = _slice_cell_series(
            cell,
            forecast,
            base_unix=base_unix,
            hours=hours,
            load_weight_lb=load_weight_lb,
        )
        if series is not None:
            points.append(series)

    status_val: HeatmapStatus = "ok" if (points or not grid_cells) else "temporarily_unavailable"
    return HeatmapPayload(
        status=status_val,
        base_utc=base_utc,
        hours=hours,
        grid_step_deg=grid_step_deg,
        points=tuple(points),
    )
