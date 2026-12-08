"""Cache-isolated synthetic storm overlay for Demo Storm Mode verification."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Final

from routing.services.geospatial import haversine_miles
from routing.services.heatmap import downsample_route_anchors
from routing.types import HourlyCellForecast, LatLon

SECONDS_PER_HOUR: Final[float] = 3600.0
DRIFT_LAT_DEG_PER_HR: Final[float] = 0.04
DRIFT_LON_DEG_PER_HR: Final[float] = 0.10
MAX_TIME_WINDOW_HR: Final[float] = 24.0
TIME_DECAY_SCALE_HR: Final[float] = 14.0
MIN_STORM_INTENSITY: Final[float] = 0.05
PEAK_SYNTH_WIND_MPH: Final[float] = 48.5
PEAK_SYNTH_GUST_MPH: Final[float] = 61.0
NORTHERN_SNOW_LAT_THRESHOLD: Final[float] = 39.5


def _select_storm_center(
    route_polylines: Sequence[Sequence[LatLon]],
) -> tuple[LatLon, float, float]:
    """Select an interior anchor on Route 1 maximizing separation from Route 2."""
    primary_anchors = downsample_route_anchors(route_polylines[0], spacing_miles=15.0)
    if not primary_anchors:
        return LatLon(lat=0.0, lon=0.0), 0.5, 50.0

    count = len(primary_anchors)
    start_idx = count // 4 if count >= 4 else 0
    end_idx = (3 * count) // 4 if count >= 4 else count
    candidate_indices = range(start_idx, max(start_idx + 1, end_idx))

    if len(route_polylines) >= 2 and route_polylines[1]:
        alt_anchors = downsample_route_anchors(route_polylines[1], spacing_miles=15.0)
        best_idx = start_idx
        best_sep = -1.0
        for idx in candidate_indices:
            anchor = primary_anchors[idx]
            min_sep = min(haversine_miles(anchor, alt) for alt in alt_anchors)
            if min_sep > best_sep:
                best_sep = min_sep
                best_idx = idx
        radius = min(85.0, max(28.0, best_sep * 0.48)) if best_sep >= 25.0 else 50.0
    else:
        best_idx = count // 2
        radius = 55.0

    fraction = best_idx / max(1, count - 1)
    return primary_anchors[best_idx], fraction, radius


def _storm_intensity_at(
    lat_cell: float,
    lon_cell: float,
    *,
    ts_unix: int,
    center: LatLon,
    peak_unix: float,
    radius_miles: float,
) -> float:
    """Compute dimensionless moving-storm intensity in [0.0, 1.0] for a spatial cell and hour."""
    dt_hr = (ts_unix - peak_unix) / SECONDS_PER_HOUR
    if abs(dt_hr) > MAX_TIME_WINDOW_HR:
        return 0.0
    storm_pos = LatLon(
        lat=center.lat + DRIFT_LAT_DEG_PER_HR * dt_hr,
        lon=center.lon + DRIFT_LON_DEG_PER_HR * dt_hr,
    )
    dist_miles = haversine_miles(LatLon(lat=lat_cell, lon=lon_cell), storm_pos)
    if dist_miles >= radius_miles * 1.4:
        return 0.0
    spatial_w = math.exp(-((dist_miles / radius_miles) ** 2))
    temporal_w = math.exp(-((dt_hr / TIME_DECAY_SCALE_HR) ** 2))
    return spatial_w * temporal_w


def _overlay_single_cell(
    forecast: HourlyCellForecast,
    *,
    center: LatLon,
    peak_unix: float,
    radius_miles: float,
) -> HourlyCellForecast:
    """Return a new HourlyCellForecast with deterministic moving storm intensity."""
    is_northern = center.lat >= NORTHERN_SNOW_LAT_THRESHOLD
    wind_out: list[float] = []
    gust_out: list[float] = []
    rain_out: list[float] = []
    snow_out: list[float] = []

    for ts, wind, gust, rain, snow in zip(
        forecast.times_unix,
        forecast.wind_mph,
        forecast.wind_gusts_mph,
        forecast.rain_in_hr,
        forecast.snow_in_hr,
        strict=True,
    ):
        intensity = _storm_intensity_at(
            forecast.lat_cell,
            forecast.lon_cell,
            ts_unix=ts,
            center=center,
            peak_unix=peak_unix,
            radius_miles=radius_miles,
        )
        if intensity > MIN_STORM_INTENSITY:
            wind_out.append(max(wind, round(PEAK_SYNTH_WIND_MPH * intensity, 2)))
            gust_out.append(max(gust, round(PEAK_SYNTH_GUST_MPH * intensity, 2)))
            rain_add = 0.18 * intensity if is_northern else 0.42 * intensity
            snow_add = 1.60 * intensity if is_northern else 0.0
            rain_out.append(round(rain + rain_add, 2))
            snow_out.append(round(snow + snow_add, 2))
        else:
            wind_out.append(wind)
            gust_out.append(gust)
            rain_out.append(rain)
            snow_out.append(snow)

    return HourlyCellForecast(
        lat_cell=forecast.lat_cell,
        lon_cell=forecast.lon_cell,
        stale=forecast.stale,
        times_unix=forecast.times_unix,
        wind_mph=tuple(wind_out),
        wind_gusts_mph=tuple(gust_out),
        rain_in_hr=tuple(rain_out),
        snow_in_hr=tuple(snow_out),
    )


def apply_demo_storm_overlay(
    forecasts_by_cell: Mapping[tuple[float, float], HourlyCellForecast],
    *,
    route_polylines: Sequence[Sequence[LatLon]],
    departure_utc: datetime,
    primary_driving_sec: int,
) -> dict[tuple[float, float], HourlyCellForecast]:
    """Overlay a synthetic moving storm onto fresh forecast objects without writing to cache."""
    if not forecasts_by_cell or not route_polylines or not route_polylines[0]:
        return dict(forecasts_by_cell)

    center, anchor_fraction, radius_miles = _select_storm_center(route_polylines)
    peak_unix = departure_utc.astimezone(UTC).timestamp() + anchor_fraction * max(
        3600,
        primary_driving_sec,
    )
    return {
        cell: _overlay_single_cell(
            forecast,
            center=center,
            peak_unix=peak_unix,
            radius_miles=radius_miles,
        )
        for cell, forecast in forecasts_by_cell.items()
    }
