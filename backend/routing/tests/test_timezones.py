"""Unit tests for offline IANA timezone lookup, DST gap rejection, and fold handling."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from routing.api.exceptions import InvalidDepartureError
from routing.services.timezones import (
    clamp_outbound_departure_utc,
    floor_to_utc_hour,
    parse_origin_departure_to_utc,
    resolve_timezone,
)


@pytest.mark.parametrize(
    ("lat", "lon", "expected_tz"),
    [
        (34.0522, -118.2437, "America/Los_Angeles"),
        (39.7392, -104.9903, "America/Denver"),
        (33.4484, -112.0740, "America/Phoenix"),
        (49.8951, -97.1384, "America/Winnipeg"),
        (0.0, -140.0, "Etc/GMT+9"),
        (95.0, 0.0, "UTC"),
    ],
)
def test_resolve_timezone_for_us_cross_border_and_ocean_points(
    lat: float,
    lon: float,
    expected_tz: str,
) -> None:
    """Offline lookup resolves continental, cross-border, and ocean/bounds fallback zones."""
    assert resolve_timezone(lat=lat, lon=lon) == expected_tz


def test_parse_origin_departure_handles_winter_pst_and_summer_pdt() -> None:
    """Departure conversion anchors strictly to origin_tz across standard and daylight time."""
    winter_now = datetime(2026, 12, 8, 12, 0, tzinfo=UTC)
    summer_now = datetime(2026, 6, 15, 12, 0, tzinfo=UTC)

    winter_utc = parse_origin_departure_to_utc(
        "2026-12-08T08:00",
        "America/Los_Angeles",
        now_utc=winter_now,
    )
    summer_utc = parse_origin_departure_to_utc(
        "2026-06-15T08:00",
        "America/Los_Angeles",
        now_utc=summer_now,
    )

    assert winter_utc == datetime(2026, 12, 8, 16, 0, tzinfo=UTC)
    assert summer_utc == datetime(2026, 6, 15, 15, 0, tzinfo=UTC)


def test_parse_origin_departure_rejects_dst_spring_forward_gap() -> None:
    """Nonexistent spring-forward hour raises InvalidDepartureError while Phoenix accepts it."""
    now_ref = datetime(2026, 3, 8, 6, 0, tzinfo=UTC)

    with pytest.raises(InvalidDepartureError, match="Daylight Saving Time"):
        parse_origin_departure_to_utc(
            "2026-03-08T02:30",
            "America/Los_Angeles",
            now_utc=now_ref,
        )

    phoenix_utc = parse_origin_departure_to_utc(
        "2026-03-08T02:30",
        "America/Phoenix",
        now_utc=now_ref,
    )
    assert phoenix_utc == datetime(2026, 3, 8, 9, 30, tzinfo=UTC)


def test_parse_origin_departure_resolves_ambiguous_fall_back_with_fold_zero() -> None:
    """Repeated fall-back hour resolves deterministically to first occurrence (PDT, fold=0)."""
    now_ref = datetime(2026, 11, 1, 6, 0, tzinfo=UTC)
    result = parse_origin_departure_to_utc(
        "2026-11-01T01:30",
        "America/Los_Angeles",
        now_utc=now_ref,
    )
    assert result == datetime(2026, 11, 1, 8, 30, tzinfo=UTC)


def test_departure_window_grace_period_and_horizon_validation() -> None:
    """Departures within 15m past pass and clamp outbound; older or >7d future fail cleanly."""
    now_ref = datetime(2026, 12, 8, 16, 0, tzinfo=UTC)

    # 07:50 PST == 15:50 UTC (10 minutes in the past -> allowed and clamped to 16:00 UTC)
    within_grace = parse_origin_departure_to_utc(
        "2026-12-08T07:50",
        "America/Los_Angeles",
        now_utc=now_ref,
    )
    assert within_grace == datetime(2026, 12, 8, 15, 50, tzinfo=UTC)
    assert clamp_outbound_departure_utc(within_grace, now_utc=now_ref) == now_ref

    # 07:44 PST == 15:44 UTC (16 minutes in the past -> rejected)
    with pytest.raises(InvalidDepartureError, match="15 minutes"):
        parse_origin_departure_to_utc(
            "2026-12-08T07:44",
            "America/Los_Angeles",
            now_utc=now_ref,
        )

    # 8 days in the future -> rejected
    with pytest.raises(InvalidDepartureError, match="7-day"):
        parse_origin_departure_to_utc(
            "2026-12-16T09:00",
            "America/Los_Angeles",
            now_utc=now_ref,
        )


def test_floor_to_utc_hour() -> None:
    """floor_to_utc_hour strips minutes, seconds, and microseconds cleanly."""
    ts = datetime(2026, 12, 8, 16, 45, 30, 123456, tzinfo=UTC)
    assert floor_to_utc_hour(ts) == datetime(2026, 12, 8, 16, 0, tzinfo=UTC)
