"""Unified 0.1-deg Open-Meteo batch client, unit assertions, stale fallback, and quota guard."""

from __future__ import annotations

import math
import threading
import time
from bisect import bisect_left
from collections import deque
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Final

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.api.exceptions import (
    WEATHER_UNAVAILABLE,
    DomainError,
    UpstreamRateLimitError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)
from routing.services.heatmap import snap_to_weather_cell
from routing.services.storm_overlay import apply_demo_storm_overlay
from routing.types import HourlyCellForecast, WeatherBatchOutcome, WeatherReading

__all__ = [
    "apply_demo_storm_overlay",
    "extract_weather_at_eta",
    "fetch_weather_cells",
    "reset_weather_quota_window",
]

OPEN_METEO_FORECAST_URL: Final[str] = "https://api.open-meteo.com/v1/forecast"
BATCH_CHUNK_SIZE: Final[int] = 60
MAX_WORKERS: Final[int] = 4
QUOTA_WINDOW_SEC: Final[float] = 60.0
SECONDS_PER_HOUR: Final[int] = 3600
EXPECTED_UNITS: Final[dict[str, str]] = {
    "wind_speed_10m": "mp/h",
    "wind_gusts_10m": "mp/h",
    "rain": "inch",
    "showers": "inch",
    "snowfall": "inch",
}

_QUOTA_LOCK: Final[threading.Lock] = threading.Lock()
_RECENT_LOCATION_CALLS: Final[deque[tuple[float, int]]] = deque()


class _WeatherContractError(UpstreamServiceError):
    """Raised when Open-Meteo returns incompatible units that must never fall back to cache."""

    error_code = WEATHER_UNAVAILABLE


@dataclass(frozen=True, slots=True)
class _CachedCellEntry:
    """Picklable 0.1-deg cell cache entry storing fetch epoch for fresh/stale checks."""

    fetched_at_unix: float
    forecast: HourlyCellForecast


def reset_weather_quota_window() -> None:
    """Clear the in-memory rolling 60-second Open-Meteo quota window (for tests)."""
    with _QUOTA_LOCK:
        _RECENT_LOCATION_CALLS.clear()


def _cell_cache_key(cell: tuple[float, float]) -> str:
    """Build single-key weather cache identifier for a snapped 0.1-deg cell."""
    return f"wx:v1:{cell[0]:.1f}:{cell[1]:.1f}"


def _dedupe_priority_cells(
    checkpoint_cells: Sequence[tuple[float, float]],
    heatmap_cells: Sequence[tuple[float, float]],
) -> tuple[list[tuple[float, float]], set[tuple[float, float]], set[tuple[float, float]]]:
    """Snap and deduplicate coordinates with route checkpoints strictly before heatmap cells."""
    ordered: list[tuple[float, float]] = []
    seen: set[tuple[float, float]] = set()
    cp_set: set[tuple[float, float]] = set()
    hm_only_set: set[tuple[float, float]] = set()

    for lat, lon in checkpoint_cells:
        cell = snap_to_weather_cell(lat, lon)
        if cell not in seen:
            seen.add(cell)
            cp_set.add(cell)
            ordered.append(cell)

    for lat, lon in heatmap_cells:
        cell = snap_to_weather_cell(lat, lon)
        if cell not in seen:
            seen.add(cell)
            hm_only_set.add(cell)
            ordered.append(cell)

    return ordered, cp_set, hm_only_set


def _partition_cache_entries(
    ordered_cells: Sequence[tuple[float, float]],
) -> tuple[
    dict[tuple[float, float], HourlyCellForecast],
    dict[tuple[float, float], HourlyCellForecast],
    list[tuple[float, float]],
    int,
]:
    """Read cached cells in bulk and split fresh hits, aged stale fallbacks, and misses."""
    keys = [_cell_cache_key(cell) for cell in ordered_cells]
    raw_cached = cache.get_many(keys) if keys else {}
    now_unix = time.time()
    fresh_window = float(getattr(settings, "WEATHER_FRESH_WINDOW_SEC", 1800))

    fresh_map: dict[tuple[float, float], HourlyCellForecast] = {}
    stale_fallbacks: dict[tuple[float, float], HourlyCellForecast] = {}
    missed_cells: list[tuple[float, float]] = []
    cache_hits = 0

    for cell, key in zip(ordered_cells, keys, strict=True):
        entry = raw_cached.get(key)
        if not isinstance(entry, _CachedCellEntry):
            missed_cells.append(cell)
            continue
        age_sec = now_unix - entry.fetched_at_unix
        if age_sec <= fresh_window:
            fresh_map[cell] = replace(entry.forecast, stale=False)
            cache_hits += 1
        else:
            stale_fallbacks[cell] = replace(entry.forecast, stale=True)
            missed_cells.append(cell)

    return fresh_map, stale_fallbacks, missed_cells, cache_hits


def _reserve_location_quota(requested_count: int) -> int:
    """Reserve up to OPEN_METEO_MAX_LOCATIONS_PER_MIN across a thread-safe 60-second window."""
    if requested_count <= 0:
        return 0
    max_per_min = int(getattr(settings, "OPEN_METEO_MAX_LOCATIONS_PER_MIN", 480))
    now_mono = time.monotonic()

    with _QUOTA_LOCK:
        while _RECENT_LOCATION_CALLS and now_mono - _RECENT_LOCATION_CALLS[0][0] > QUOTA_WINDOW_SEC:
            _RECENT_LOCATION_CALLS.popleft()
        used = sum(count for _ts, count in _RECENT_LOCATION_CALLS)
        allowed = min(requested_count, max(0, max_per_min - used))
        if allowed > 0:
            _RECENT_LOCATION_CALLS.append((now_mono, allowed))
        return allowed


def _coerce_float(value: object) -> float | None:
    """Coerce numeric JSON scalar to float while rejecting booleans and None."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def _coerce_measurement(value: object) -> float | None:
    """Coerce a physical reading, treating NaN, infinite or negative values as missing."""
    number = _coerce_float(value)
    if number is None or not math.isfinite(number) or number < 0.0:
        return None
    return number


def _assert_expected_units(item: dict[object, object]) -> None:
    """Validate Open-Meteo hourly_units contract to fail loudly on silent metric drift."""
    units = item.get("hourly_units")
    if not isinstance(units, dict):
        msg = "Weather provider omitted hourly_units metadata."
        raise _WeatherContractError(msg)
    for field_name, expected_unit in EXPECTED_UNITS.items():
        actual_unit = units.get(field_name)
        if actual_unit != expected_unit:
            msg = (
                f"Unexpected unit for '{field_name}': "
                f"expected '{expected_unit}', got '{actual_unit}'."
            )
            raise _WeatherContractError(msg)


def _build_cell_forecast_from_columns(
    cell: tuple[float, float],
    columns: tuple[list[object], ...],
) -> HourlyCellForecast:
    """Keep hours with finite, non-negative readings, sum rain + showers, and build the forecast."""
    raw_time, raw_wind, raw_gusts, raw_rain, raw_showers, raw_snow = columns
    times_out: list[int] = []
    wind_out: list[float] = []
    gusts_out: list[float] = []
    rain_out: list[float] = []
    snow_out: list[float] = []

    for ts_v, w_v, g_v, r_v, sh_v, sn_v in zip(
        raw_time,
        raw_wind,
        raw_gusts,
        raw_rain,
        raw_showers,
        raw_snow,
        strict=True,
    ):
        ts_num = _coerce_float(ts_v)
        wind_num = _coerce_measurement(w_v)
        rain_num = _coerce_measurement(r_v)
        showers_num = _coerce_measurement(sh_v)
        snow_num = _coerce_measurement(sn_v)
        if (
            ts_num is None
            or wind_num is None
            or rain_num is None
            or showers_num is None
            or snow_num is None
        ):
            continue
        gust_num = _coerce_measurement(g_v)
        times_out.append(int(ts_num))
        wind_out.append(wind_num)
        gusts_out.append(gust_num if gust_num is not None else wind_num)
        rain_out.append(rain_num + showers_num)
        snow_out.append(snow_num)

    if not times_out:
        msg = "Weather provider returned no usable forecast hours."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE)

    return HourlyCellForecast(
        lat_cell=cell[0],
        lon_cell=cell[1],
        stale=False,
        times_unix=tuple(times_out),
        wind_mph=tuple(wind_out),
        wind_gusts_mph=tuple(gusts_out),
        rain_in_hr=tuple(rain_out),
        snow_in_hr=tuple(snow_out),
    )


def _parse_single_cell_payload(
    cell: tuple[float, float],
    item: object,
) -> HourlyCellForecast:
    """Validate units and parse one Open-Meteo cell forecast, summing rain + showers."""
    if not isinstance(item, dict):
        msg = "Unexpected cell structure from weather provider."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE)
    _assert_expected_units(item)

    hourly = item.get("hourly")
    if not isinstance(hourly, dict):
        msg = "Weather provider omitted hourly forecast series."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE)

    keys = ("time", "wind_speed_10m", "wind_gusts_10m", "rain", "showers", "snowfall")
    raw_cols = [hourly.get(k) for k in keys]
    if not all(isinstance(col, list) for col in raw_cols):
        msg = "Weather provider returned malformed hourly arrays."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE)

    typed_cols = tuple(col for col in raw_cols if isinstance(col, list))
    first_len = len(typed_cols[0])
    if (
        len(typed_cols) != len(keys)
        or first_len == 0
        or any(len(c) != first_len for c in typed_cols)
    ):
        msg = "Weather provider returned empty or mismatched hourly array lengths."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE)

    return _build_cell_forecast_from_columns(cell, typed_cols)


def _request_open_meteo_chunk(chunk: Sequence[tuple[float, float]]) -> list[HourlyCellForecast]:
    """Execute one batched HTTP GET against Open-Meteo for up to 60 coordinates."""
    timeout = httpx.Timeout(
        connect=float(getattr(settings, "HTTP_CONNECT_TIMEOUT_SEC", 5.0)),
        read=float(getattr(settings, "HTTP_READ_TIMEOUT_SEC", 25.0)),
        write=5.0,
        pool=5.0,
    )
    params = {
        "latitude": ",".join(f"{lat:.1f}" for lat, _lon in chunk),
        "longitude": ",".join(f"{lon:.1f}" for _lat, lon in chunk),
        "hourly": "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "GMT",
        "timeformat": "unixtime",
        "forecast_days": "7",
    }
    try:
        with httpx.Client(timeout=timeout) as client:
            response = client.get(OPEN_METEO_FORECAST_URL, params=params)
    except httpx.TimeoutException:
        msg = "Weather forecast request timed out."
        raise UpstreamTimeoutError(msg, code=WEATHER_UNAVAILABLE) from None
    except httpx.HTTPError:
        msg = "Unable to reach weather forecast provider."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE) from None

    if response.status_code == 429:
        msg = "Weather forecast rate limit reached."
        raise UpstreamRateLimitError(msg)
    if response.status_code != 200:
        msg = f"Weather forecast failed with HTTP {response.status_code}."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE)

    try:
        payload: object = response.json()
    except ValueError:
        msg = "Invalid JSON from weather forecast provider."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE) from None

    if len(chunk) == 1 and isinstance(payload, dict):
        items: list[object] = [payload]
    elif isinstance(payload, list) and len(payload) == len(chunk):
        items = payload
    else:
        msg = "Unexpected batch payload shape from weather forecast provider."
        raise UpstreamServiceError(msg, code=WEATHER_UNAVAILABLE)

    return [_parse_single_cell_payload(cell, item) for cell, item in zip(chunk, items, strict=True)]


def _execute_chunk_safe(
    chunk: Sequence[tuple[float, float]],
) -> tuple[Sequence[tuple[float, float]], list[HourlyCellForecast], DomainError | None]:
    """Run one chunk fetch, keeping contract errors fatal while surfacing transient failures."""
    try:
        return chunk, _request_open_meteo_chunk(chunk), None
    except _WeatherContractError:
        raise
    except (UpstreamRateLimitError, UpstreamTimeoutError, UpstreamServiceError) as exc:
        return chunk, [], exc


def _dispatch_open_meteo_chunks(
    allowed_cells: Sequence[tuple[float, float]],
) -> list[tuple[Sequence[tuple[float, float]], list[HourlyCellForecast], DomainError | None]]:
    """Fetch 60-cell Open-Meteo batches sequentially (1 chunk) or in parallel (up to 4)."""
    chunks = [
        allowed_cells[idx : idx + BATCH_CHUNK_SIZE]
        for idx in range(0, len(allowed_cells), BATCH_CHUNK_SIZE)
    ]
    if not chunks:
        return []
    if len(chunks) == 1:
        return [_execute_chunk_safe(chunks[0])]
    with ThreadPoolExecutor(max_workers=min(MAX_WORKERS, len(chunks))) as pool:
        return list(pool.map(_execute_chunk_safe, chunks))


def fetch_weather_cells(
    *,
    checkpoint_cells: Sequence[tuple[float, float]],
    heatmap_cells: Sequence[tuple[float, float]] = (),
) -> WeatherBatchOutcome:
    """Fetch unified 0.1-deg weather cells via cache, priority quota guard, and Open-Meteo."""
    ordered_cells, cp_set, hm_only_set = _dedupe_priority_cells(checkpoint_cells, heatmap_cells)
    forecasts_by_cell, stale_fallbacks, missed_cells, cache_hits = _partition_cache_entries(
        ordered_cells,
    )
    stale_cells_served = 0
    heatmap_quota_skipped = False
    allowed_count = _reserve_location_quota(len(missed_cells))
    allowed_cells = missed_cells[:allowed_count]

    for cell in missed_cells[allowed_count:]:
        if cell in stale_fallbacks:
            forecasts_by_cell[cell] = stale_fallbacks[cell]
            stale_cells_served += 1
        elif cell in hm_only_set:
            heatmap_quota_skipped = True

    now_unix = time.time()
    new_cache_entries: dict[str, _CachedCellEntry] = {}
    first_transient_error: DomainError | None = None
    for chunk, parsed_list, err in _dispatch_open_meteo_chunks(allowed_cells):
        if err is not None:
            first_transient_error = first_transient_error or err
            for cell in chunk:
                if cell in stale_fallbacks:
                    forecasts_by_cell[cell] = stale_fallbacks[cell]
                    stale_cells_served += 1
            continue
        for forecast in parsed_list:
            cell = (forecast.lat_cell, forecast.lon_cell)
            forecasts_by_cell[cell] = forecast
            new_cache_entries[_cell_cache_key(cell)] = _CachedCellEntry(now_unix, forecast)

    if new_cache_entries:
        cache.set_many(new_cache_entries, timeout=int(getattr(settings, "CACHE_TTL_SEC", 21600)))

    if first_transient_error is not None:
        cp_covered = any(cell in forecasts_by_cell for cell in cp_set)
        if (cp_set and not cp_covered) or (not cp_set and hm_only_set and not forecasts_by_cell):
            raise first_transient_error

    return WeatherBatchOutcome(
        forecasts_by_cell=forecasts_by_cell,
        open_meteo_locations=len(allowed_cells),
        cache_hits=cache_hits,
        cache_misses=len(missed_cells),
        stale_cells_served=stale_cells_served,
        heatmap_quota_skipped=heatmap_quota_skipped,
    )


def _find_hour_index(times_unix: tuple[int, ...], target_unix: int) -> int | None:
    """Locate exact hourly timestamp index using O(1) offset probe with bisect fallback."""
    first_ts = times_unix[0]
    if target_unix < first_ts or target_unix > times_unix[-1]:
        return None
    if (target_unix - first_ts) % SECONDS_PER_HOUR == 0:
        est_idx = (target_unix - first_ts) // SECONDS_PER_HOUR
        if 0 <= est_idx < len(times_unix) and times_unix[est_idx] == target_unix:
            return est_idx
    idx = bisect_left(times_unix, target_unix)
    if idx < len(times_unix) and times_unix[idx] == target_unix:
        return idx
    return None


def extract_weather_at_eta(
    forecast: HourlyCellForecast,
    eta_utc: datetime,
) -> WeatherReading | None:
    """Extract ETA-aligned weather (nearest UTC hour for wind; ceiling hour for precip)."""
    if not forecast.times_unix:
        return None

    eta_unix = eta_utc.astimezone(UTC).timestamp()
    wind_hour_unix = math.floor((eta_unix + 1800.0) / float(SECONDS_PER_HOUR)) * SECONDS_PER_HOUR
    precip_hour_unix = math.ceil(eta_unix / float(SECONDS_PER_HOUR)) * SECONDS_PER_HOUR

    wind_idx = _find_hour_index(forecast.times_unix, wind_hour_unix)
    precip_idx = _find_hour_index(forecast.times_unix, precip_hour_unix)
    if wind_idx is None or precip_idx is None:
        return None

    return WeatherReading(
        wind_mph=forecast.wind_mph[wind_idx],
        wind_gusts_mph=forecast.wind_gusts_mph[wind_idx],
        rain_in_hr=forecast.rain_in_hr[precip_idx],
        snow_in_hr=forecast.snow_in_hr[precip_idx],
    )
