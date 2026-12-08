"""Offline (lat, lon) -> IANA timezone lookup and DST-safe UTC conversion helpers."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Final
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from timezonefinder import TimezoneFinder

from routing.api.exceptions import InvalidDepartureError

_TIMEZONE_FINDER: Final[TimezoneFinder] = TimezoneFinder()

PAST_DEPARTURE_GRACE_SEC: Final[int] = 15 * 60
MAX_DEPARTURE_HORIZON_DAYS: Final[int] = 7

_DEPARTURE_LOCAL_RE: Final[re.Pattern[str]] = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$",
)


def resolve_timezone(lat: float, lon: float) -> str:
    """Resolve geographic coordinates to an offline IANA timezone, falling back to 'UTC'."""
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return "UTC"
    tz_name = _TIMEZONE_FINDER.timezone_at(lng=lon, lat=lat)
    if not tz_name:
        return "UTC"
    try:
        ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        return "UTC"
    return tz_name


def parse_origin_departure_to_utc(
    departure_local: str,
    origin_tz: str,
    *,
    now_utc: datetime | None = None,
) -> datetime:
    """Parse raw origin-local wall-clock time to UTC, rejecting DST gaps and out-of-window dates."""
    match = _DEPARTURE_LOCAL_RE.match(departure_local.strip())
    if match is None:
        msg = "departure_local must match YYYY-MM-DDTHH:mm without timezone offset."
        raise InvalidDepartureError(msg)

    year = int(match.group(1))
    month = int(match.group(2))
    day = int(match.group(3))
    hour = int(match.group(4))
    minute = int(match.group(5))
    second = int(match.group(6)) if match.group(6) is not None else 0

    try:
        tz = ZoneInfo(origin_tz)
    except ZoneInfoNotFoundError:
        msg = f"Unknown origin timezone '{origin_tz}'."
        raise InvalidDepartureError(msg) from None

    try:
        # Ambiguous fall-back hours resolve deterministically to their first occurrence (fold=0).
        candidate = datetime(year, month, day, hour, minute, second, tzinfo=tz, fold=0)
    except ValueError as exc:
        msg = f"Invalid calendar date or time '{departure_local}'."
        raise InvalidDepartureError(msg) from exc

    departure_utc = candidate.astimezone(UTC)
    round_tripped = departure_utc.astimezone(tz)
    expected_wall = (year, month, day, hour, minute, second)
    actual_wall = (
        round_tripped.year,
        round_tripped.month,
        round_tripped.day,
        round_tripped.hour,
        round_tripped.minute,
        round_tripped.second,
    )
    if actual_wall != expected_wall:
        msg = (
            f"Local time '{departure_local}' does not exist in {origin_tz} "
            "due to a Daylight Saving Time transition."
        )
        raise InvalidDepartureError(msg)

    reference_now = now_utc.astimezone(UTC) if now_utc is not None else datetime.now(tz=UTC)
    if departure_utc < reference_now - timedelta(seconds=PAST_DEPARTURE_GRACE_SEC):
        msg = "Departure time cannot be more than 15 minutes in the past."
        raise InvalidDepartureError(msg)
    if departure_utc > reference_now + timedelta(days=MAX_DEPARTURE_HORIZON_DAYS):
        msg = "Departure time exceeds the 7-day weather forecast horizon."
        raise InvalidDepartureError(msg)

    return departure_utc


def clamp_outbound_departure_utc(
    departure_utc: datetime,
    *,
    now_utc: datetime | None = None,
) -> datetime:
    """Clamp departure_utc to now_utc when inside the 15-minute grace window for routing APIs."""
    normalized_departure = departure_utc.astimezone(UTC)
    reference_now = now_utc.astimezone(UTC) if now_utc is not None else datetime.now(tz=UTC)
    return max(normalized_departure, reference_now)


def floor_to_utc_hour(timestamp_utc: datetime) -> datetime:
    """Floor an aware timestamp to the start of its UTC hour."""
    return timestamp_utc.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
