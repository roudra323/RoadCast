"""Pure resolver turning a typed day and time ("tomorrow", "06:00") into an origin wall clock.

The AI only reports what the user wrote. All calendar maths happens here, on the origin's clock.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from routing.api.exceptions import InvalidDepartureError
from routing.services.timezones import MAX_DEPARTURE_HORIZON_DAYS, parse_origin_departure_to_utc

LOCAL_FORMAT: Final[str] = "%Y-%m-%dT%H:%M"
ROUND_UP_MINUTES: Final[int] = 5
WEEKDAYS: Final[tuple[str, ...]] = (
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
)
_TIME_RE: Final[re.Pattern[str]] = re.compile(r"([01]\d|2[0-3]):([0-5]\d)")
_MONTH_DAY_RE: Final[re.Pattern[str]] = re.compile(r"(\d{2})-(\d{2})")


@dataclass(frozen=True, slots=True)
class DepartureText:
    """Departure as the user worded it; empty strings mean "not stated"."""

    day: str = ""
    time_24h: str = ""
    hours_from_now: str = ""


@dataclass(frozen=True, slots=True)
class ResolvedDeparture:
    """Origin-local `YYYY-MM-DDTHH:mm`, or None, with a note when the user should know why."""

    departure_local: str | None
    note: str | None = None


def _month_day_date(day: str, today: date) -> date | None:
    """Resolve 'MM-DD' to its next occurrence, or None when it is not a real date."""
    match = _MONTH_DAY_RE.fullmatch(day)
    if match is None:
        return None
    for year in (today.year, today.year + 1):
        try:
            candidate = date(year, int(match.group(1)), int(match.group(2)))
        except ValueError:
            continue
        if candidate >= today:
            return candidate
    return None


def _candidate_date(day: str, time_24h: str, now_local: datetime) -> date | None:
    """Resolve a day word to a calendar date on the origin's clock."""
    today = now_local.date()
    is_time_past = time_24h < now_local.strftime("%H:%M")
    if day == "today":
        return today
    if day == "tomorrow":
        return today + timedelta(days=1)
    if day == "day_after_tomorrow":
        return today + timedelta(days=2)
    if day in WEEKDAYS:
        days_ahead = (WEEKDAYS.index(day) - today.weekday()) % 7
        if days_ahead == 0 and is_time_past:
            days_ahead = 7
        return today + timedelta(days=days_ahead)
    if day == "":
        return today + timedelta(days=1 if is_time_past else 0)
    return _month_day_date(day, today)


def _day_note(typed_day: str, day: date, today: date) -> str | None:
    """Say which date was used when the typed words left it open."""
    if not typed_day:
        return f"No day given, so I used {day:%A}, {day:%B} {day.day}."
    if typed_day in WEEKDAYS and day == today:
        return f"I read {day:%A} as today, {day:%B} {day.day}."
    return None


def _resolve_relative(hours_text: str, now_utc: datetime, tz: ZoneInfo) -> ResolvedDeparture:
    """Resolve "now" or "in N hours", rounded up to five minutes so it is not instantly past."""
    try:
        hours = float(hours_text)
    except ValueError:
        hours = math.nan
    if not 0 <= hours <= MAX_DEPARTURE_HORIZON_DAYS * 24:
        return ResolvedDeparture(None, "I couldn't use that departure time. Please pick one.")
    step_sec = ROUND_UP_MINUTES * 60
    target_sec = math.ceil((now_utc.timestamp() + hours * 3600) / step_sec) * step_sec
    local = datetime.fromtimestamp(target_sec, tz=UTC).astimezone(tz)
    return ResolvedDeparture(local.strftime(LOCAL_FORMAT))


def resolve_departure(
    text: DepartureText,
    origin_tz: str,
    *,
    now_utc: datetime | None = None,
) -> ResolvedDeparture:
    """Resolve a typed departure on the origin's clock, enforcing the normal departure limits."""
    reference_now = now_utc if now_utc is not None else datetime.now(tz=UTC)
    tz = ZoneInfo(origin_tz)
    if text.hours_from_now:
        resolved = _resolve_relative(text.hours_from_now, reference_now, tz)
    elif not _TIME_RE.fullmatch(text.time_24h):
        if not text.day and not text.time_24h:
            return ResolvedDeparture(None)
        return ResolvedDeparture(
            None, "Pick a departure time; I need an exact time such as 6:00 AM."
        )
    else:
        now_local = reference_now.astimezone(tz)
        day = _candidate_date(text.day, text.time_24h, now_local)
        if day is None:
            return ResolvedDeparture(None, "I couldn't read the departure date. Please pick one.")
        note = _day_note(text.day, day, now_local.date())
        resolved = ResolvedDeparture(f"{day.isoformat()}T{text.time_24h}", note)

    if resolved.departure_local is None:
        return resolved
    try:
        parse_origin_departure_to_utc(resolved.departure_local, origin_tz, now_utc=reference_now)
    except InvalidDepartureError as exc:
        return ResolvedDeparture(None, exc.message)
    return resolved
