"""Tests for typed departures, weight units, place lookup and the trip parse endpoint."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from django.core.cache import cache
from rest_framework import status
from rest_framework.test import APIClient

from routing.api.exceptions import AiUnavailableError, UpstreamServiceError
from routing.services import tomtom, trip_parser
from routing.services.trip_departure import DepartureText, resolve_departure
from routing.tests.factories import fake_ai
from routing.types import GeocodeMatch

DENVER = GeocodeMatch("Denver, CO, United States", 39.74, -104.99, "America/Denver")
SALT_LAKE = GeocodeMatch("Salt Lake City, UT, United States", 40.76, -111.89, "America/Denver")
# Tuesday Dec 29 in UTC, but still Monday Dec 28, 7:02 PM in Denver.
NOW_UTC = datetime(2026, 12, 29, 2, 2, tzinfo=UTC)


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    """Each test starts with an empty cache."""
    cache.clear()


def _fields(**stated: str) -> dict[str, str]:
    """Build a full extraction where only the given fields are stated."""
    return {**dict.fromkeys(trip_parser.FIELD_NAMES, ""), **stated}


def _fake_places(monkeypatch: pytest.MonkeyPatch) -> None:
    """Serve Denver and Salt Lake City from place search; nothing else exists."""
    known = {"Denver": (DENVER,), "Salt Lake City": (SALT_LAKE,)}
    monkeypatch.setattr(tomtom, "search_places", lambda query: known.get(query, ()))


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (DepartureText("tomorrow", "06:00"), "2026-12-29T06:00"),
        (DepartureText("today", "21:00"), "2026-12-28T21:00"),
        (DepartureText("day_after_tomorrow", "06:00"), "2026-12-30T06:00"),
        (DepartureText("friday", "06:00"), "2027-01-01T06:00"),
        (DepartureText("monday", "21:00"), "2026-12-28T21:00"),
        (DepartureText("monday", "06:00"), "2027-01-04T06:00"),
        (DepartureText("01-02", "06:00"), "2027-01-02T06:00"),
        (DepartureText("", "06:00"), "2026-12-29T06:00"),
        (DepartureText("", "21:00"), "2026-12-28T21:00"),
        (DepartureText(hours_from_now="0"), "2026-12-28T19:05"),
        (DepartureText(hours_from_now="3"), "2026-12-28T22:05"),
    ],
)
def test_departures_resolve_on_the_origin_clock(text: DepartureText, expected: str) -> None:
    """Day words follow the origin's date, not the UTC date."""
    assert resolve_departure(text, "America/Denver", now_utc=NOW_UTC).departure_local == expected


@pytest.mark.parametrize(
    "text",
    [
        DepartureText("tomorrow", ""),
        DepartureText("tomorrow", "6am"),
        DepartureText("today", "06:00"),
        DepartureText("01-20", "06:00"),
        DepartureText("02-30", "06:00"),
        DepartureText("someday", "06:00"),
        DepartureText(hours_from_now="soon"),
        DepartureText(hours_from_now="nan"),
        DepartureText(hours_from_now="-2"),
        DepartureText(hours_from_now="9999"),
    ],
)
def test_unusable_departures_stay_blank_with_a_note(text: DepartureText) -> None:
    """Vague, past, unreal and too-distant departures are explained, never guessed."""
    resolved = resolve_departure(text, "America/Denver", now_utc=NOW_UTC)
    assert resolved.departure_local is None
    assert resolved.note


def test_dst_gap_stays_blank_and_unstated_departure_has_no_note() -> None:
    """2:30 AM does not exist on the spring-forward date."""
    now_utc = datetime(2026, 3, 7, 18, 0, tzinfo=UTC)
    gap = resolve_departure(DepartureText("tomorrow", "02:30"), "America/Denver", now_utc=now_utc)
    assert gap.departure_local is None
    assert "Daylight Saving" in str(gap.note)
    assert resolve_departure(DepartureText(), "America/Denver", now_utc=NOW_UTC).note is None


@pytest.mark.parametrize(
    ("value", "unit", "expected_lb", "has_note"),
    [
        ("42,000", "lb", 42_000, False),
        ("42000", "", 42_000, True),
        ("20", "us_ton", 40_000, False),
        ("20", "tonne", 44_092, False),
        ("42000", "lbs", 42_000, False),
        ("1000", "kg", 2_205, False),
        ("", "", None, False),
        ("150001", "lb", None, True),
        ("-5", "lb", None, True),
        ("nan", "lb", None, True),
        ("heavy", "lb", None, True),
        ("5", "stone", None, True),
    ],
)
def test_weights_convert_to_pounds(
    value: str, unit: str, expected_lb: int | None, has_note: bool
) -> None:
    """Units convert in Python, and out-of-range weights are left for the user."""
    weight_lb, note = trip_parser.resolve_weight(value, unit)
    assert weight_lb == expected_lb
    assert bool(note) is has_note


def test_draft_uses_place_search_and_reports_problems(monkeypatch: pytest.MonkeyPatch) -> None:
    """An unknown origin is named, and departure waits for the origin's time zone."""
    _fake_places(monkeypatch)
    draft = trip_parser.build_draft(
        _fields(
            origin="Atlantis",
            destination="Salt Lake City",
            departure_day="tomorrow",
            departure_time="06:00",
            interval_miles="30",
            hos_breaks="yes",
        ),
        "m",
    )
    assert draft.origin is None
    assert draft.destination == SALT_LAKE
    assert draft.departure_local is None
    assert draft.interval_miles is None
    assert draft.apply_hos_breaks is True
    assert len(draft.notes) == 2
    assert "Atlantis" in draft.notes[0]


def test_namesake_on_another_continent_is_skipped() -> None:
    """Toronto, Australia ranks first in place search but cannot be driven to from Denver."""
    australia = GeocodeMatch("Toronto, NSW, Australia", -33.0, 151.6, "Australia/Sydney")
    ontario = GeocodeMatch("Toronto ON, Canada", 43.7, -79.4, "America/Toronto")
    kansas = GeocodeMatch("Toronto, KS, United States", 37.8, -96.0, "America/Chicago")
    assert trip_parser.choose_pair((DENVER,), (australia, ontario, kansas)) == (DENVER, ontario)
    assert trip_parser.choose_pair((australia, ontario), (DENVER,)) == (ontario, DENVER)
    assert trip_parser.choose_pair((DENVER,), (australia,)) == (DENVER, australia)
    assert trip_parser.choose_pair((), (ontario,)) == (None, ontario)


def test_differently_named_match_is_pointed_out(monkeypatch: pytest.MonkeyPatch) -> None:
    """A fuzzy place match is never silent; punctuation alone is not a difference."""
    monkeypatch.setattr(tomtom, "search_places", lambda _query: (DENVER,))
    assert trip_parser.build_draft(_fields(origin="denver co"), "m").notes == ()
    notes = trip_parser.build_draft(_fields(origin="Denvolia"), "m").notes
    assert notes == ('I read "Denvolia" as Denver, CO, United States.',)


def test_place_search_outage_becomes_a_note(monkeypatch: pytest.MonkeyPatch) -> None:
    """The other fields still fill when place search is down."""

    def _fail(_query: str) -> tuple[GeocodeMatch, ...]:
        raise UpstreamServiceError("down")

    monkeypatch.setattr(tomtom, "search_places", _fail)
    draft = trip_parser.build_draft(
        _fields(origin="Denver", weight_value="100", weight_unit="lb"), "m"
    )
    assert draft.load_weight_lb == 100
    assert "unavailable" in draft.notes[0]


@pytest.mark.parametrize(
    "payload", [None, {}, {**_fields(), "origin": 5}, _fields(origin="x" * 121)]
)
def test_malformed_extractions_are_rejected(payload: object) -> None:
    """Anything but short strings for every field fails closed."""
    with pytest.raises(AiUnavailableError):
        trip_parser.parse_extraction(payload, "m")


def test_parse_endpoint_contract_and_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    """The endpoint returns form values and asks the AI once per text."""
    _fake_places(monkeypatch)
    calls = fake_ai(
        monkeypatch,
        _fields(
            origin="Denver",
            destination="Salt Lake City",
            weight_value="42000",
            weight_unit="lb",
            hours_from_now="3",
        ),
    )
    client = APIClient()
    body = {"text": "42k lb Denver to Salt Lake City in 3 hours"}
    first = client.post("/api/trips/parse", body, format="json")
    client.post("/api/trips/parse", body, format="json")
    assert first.status_code == status.HTTP_200_OK
    data = first.json()
    assert data["origin"]["timezone"] == "America/Denver"
    assert data["destination"]["label"] == SALT_LAKE.label
    assert data["load_weight_lb"] == 42_000
    assert data["departure_local"] is not None
    assert data["apply_hos_breaks"] is None
    assert data["notes"] == []
    assert len(calls) == 1


def test_parse_endpoint_explains_when_nothing_is_found(monkeypatch: pytest.MonkeyPatch) -> None:
    """Off-topic text fills nothing, and over-long text is rejected."""
    fake_ai(monkeypatch, _fields())
    client = APIClient()
    empty = client.post("/api/trips/parse", {"text": "write a poem"}, format="json")
    assert empty.json()["notes"] == [trip_parser.NOTHING_FOUND_NOTE]
    too_long = client.post("/api/trips/parse", {"text": "x" * 301}, format="json")
    assert too_long.status_code == status.HTTP_400_BAD_REQUEST


def test_weekday_that_means_today_says_so() -> None:
    """A bare weekday later today is used, but the user is told which day that is."""
    now_utc = datetime(2026, 12, 28, 18, 0, tzinfo=UTC)  # Monday 11:00 in Denver
    today = resolve_departure(DepartureText("monday", "21:00"), "America/Denver", now_utc=now_utc)
    later = resolve_departure(DepartureText("tuesday", "21:00"), "America/Denver", now_utc=now_utc)
    assert today.note == "I read Monday as today, December 28."
    assert later.note is None
