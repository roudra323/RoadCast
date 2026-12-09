"""QA edge cases for the analyze/geocode request contract and normalized error responses."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APIClient

from routing.api.exceptions import summarize_validation_errors
from routing.api.serializers import AnalyzeRouteRequestSerializer
from routing.services import orchestrator
from routing.services.weather import reset_weather_quota_window


@pytest.fixture(autouse=True)
def _clean_state() -> None:
    """Every test starts with an empty cache and a fresh weather quota window."""
    cache.clear()
    reset_weather_quota_window()


def _payload(**overrides: object) -> dict[str, object]:
    """Valid baseline analyze payload with field overrides."""
    base: dict[str, object] = {
        "origin": {"lat": 34.0522, "lon": -118.2437, "label": "Los Angeles, CA"},
        "destination": {"lat": 39.7392, "lon": -104.9903, "label": "Denver, CO"},
        "departure_local": "2026-12-08T08:00",
        "load_weight_lb": 42000,
        "interval_miles": 25,
    }
    return {**base, **overrides}


def _future_la_departure(hours_ahead: float) -> str:
    """Origin-local (Los Angeles) wall-clock string `hours_ahead` from now."""
    local = datetime.now(tz=ZoneInfo("America/Los_Angeles")) + timedelta(hours=hours_ahead)
    return local.strftime("%Y-%m-%dT%H:%M")


@pytest.mark.parametrize(
    ("overrides", "bad_field"),
    [
        pytest.param({"load_weight_lb": True}, "load_weight_lb", id="bool-weight"),
        pytest.param({"load_weight_lb": 42000.5}, "load_weight_lb", id="fractional-weight"),
        pytest.param({"load_weight_lb": "heavy"}, "load_weight_lb", id="text-weight"),
        pytest.param({"load_weight_lb": None}, "load_weight_lb", id="null-weight"),
        pytest.param({"interval_miles": 0}, "interval_miles", id="zero-interval"),
        pytest.param({"interval_miles": 100}, "interval_miles", id="big-interval"),
        pytest.param({"departure_local": "2026-12-08"}, "departure_local", id="date-only"),
        pytest.param({"departure_local": "08/12/2026 08:00"}, "departure_local", id="us-format"),
        pytest.param({"departure_local": ""}, "departure_local", id="empty-departure"),
        pytest.param(
            {"origin": {"lat": 34.05, "lon": -118.24, "label": "   "}},
            "origin",
            id="blank-label",
        ),
        pytest.param({"origin": {"lat": 34.05, "label": "No lon"}}, "origin", id="missing-lon"),
        pytest.param(
            {"origin": {"lat": "nan", "lon": -118.24, "label": "NaN lat"}},
            "origin",
            id="nan-lat",
        ),
        pytest.param(
            {"destination": {"lat": 39.7, "lon": "Infinity", "label": "Inf lon"}},
            "destination",
            id="inf-lon",
        ),
        pytest.param({"destination": "Denver"}, "destination", id="string-destination"),
    ],
)
def test_serializer_rejects_malformed_fields(overrides: dict[str, object], bad_field: str) -> None:
    """Wrong types, blanks, non-finite coordinates and bad formats fail at ingress."""
    serializer = AnalyzeRouteRequestSerializer(data=_payload(**overrides))
    assert not serializer.is_valid()
    assert bad_field in serializer.errors


@pytest.mark.parametrize(
    "overrides",
    [
        pytest.param({"load_weight_lb": 0}, id="empty-trailer"),
        pytest.param({"load_weight_lb": 150_000}, id="max-weight"),
        pytest.param({"interval_miles": "10"}, id="string-interval"),
        pytest.param({"departure_local": "2026-12-08T08:00:30"}, id="with-seconds"),
        pytest.param(
            {"origin": {"lat": 90.0, "lon": 180.0, "label": "Edge of the map"}},
            id="coordinate-bounds",
        ),
        pytest.param({"unexpected_field": "ignored"}, id="unknown-field"),
    ],
)
def test_serializer_accepts_boundary_values(overrides: dict[str, object]) -> None:
    """Inclusive bounds, numeric strings and unknown extra keys are accepted."""
    serializer = AnalyzeRouteRequestSerializer(data=_payload(**overrides))
    assert serializer.is_valid(), serializer.errors


def test_serializer_defaults_optional_flags_to_false() -> None:
    """HOS and demo storm stay off unless the client opts in."""
    serializer = AnalyzeRouteRequestSerializer(data=_payload())
    assert serializer.is_valid(), serializer.errors
    command = serializer.to_command(include_debug=False)
    assert command.apply_hos_breaks is False
    assert command.demo_storm_mode is False


@pytest.mark.parametrize(
    "departure_local",
    [
        pytest.param("2027-02-30T10:00", id="feb-30"),
        pytest.param("2027-01-01T24:00", id="hour-24"),
        pytest.param("2027-01-01T10:60", id="minute-60"),
    ],
)
def test_impossible_calendar_values_return_invalid_departure(departure_local: str) -> None:
    """Regex-valid but impossible dates are 400 invalid_departure, never a 500."""
    response = APIClient().post(
        "/api/routes/analyze",
        _payload(departure_local=departure_local),
        format="json",
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.json()["error"]["code"] == "invalid_departure"


def test_departure_beyond_seven_day_horizon_is_rejected_before_upstream_calls(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Too-far departures fail fast without spending TomTom or Open-Meteo quota."""

    def _no_network(*_args: object, **_kwargs: object) -> httpx.Response:
        """Fail the test if any upstream HTTP request is attempted."""
        pytest.fail("no upstream request expected")

    monkeypatch.setattr(httpx.Client, "get", _no_network)
    response = APIClient().post(
        "/api/routes/analyze",
        _payload(departure_local=_future_la_departure(24 * 7 + 2)),
        format="json",
    )
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "7-day" in response.json()["error"]["message"]


@pytest.mark.parametrize(
    ("body", "content_type"),
    [
        pytest.param("{not json", "application/json", id="broken-json"),
        pytest.param("[]", "application/json", id="json-array"),
        pytest.param("", "application/json", id="empty-body"),
    ],
)
def test_malformed_bodies_return_normalized_json_errors(body: str, content_type: str) -> None:
    """Broken or non-object bodies still produce the shared {'error': {...}} shape."""
    response = APIClient().post("/api/routes/analyze", body, content_type=content_type)
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    error = response.json()["error"]
    assert set(error) == {"code", "message", "details"}


def test_wrong_http_method_returns_normalized_405() -> None:
    """GET on the analyze endpoint is a JSON 405, not an HTML page."""
    response = APIClient().get("/api/routes/analyze")
    assert response.status_code == status.HTTP_405_METHOD_NOT_ALLOWED
    assert response.json()["error"]["code"] == "api_error"


@pytest.mark.parametrize("query", ["a", " a ", "x" * 201])
def test_geocode_rejects_too_short_or_too_long_queries(query: str) -> None:
    """Queries under 2 characters (after trimming) or over 200 are rejected without upstream."""
    response = APIClient().get("/api/geocode", {"q": query})
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.json()["error"]["code"] == "validation_error"


@override_settings(TOMTOM_API_KEY="")
def test_missing_tomtom_key_is_a_clean_provider_error() -> None:
    """A misconfigured server reports a 502 JSON error instead of crashing."""
    response = APIClient().get("/api/geocode", {"q": "Denver"})
    assert response.status_code == status.HTTP_502_BAD_GATEWAY
    assert response.json()["error"]["code"] == "provider_not_configured"


def test_departure_inside_past_grace_window_is_accepted() -> None:
    """Departures up to 15 minutes in the past are still valid trip requests."""
    from routing.services.timezones import parse_origin_departure_to_utc

    now = datetime(2026, 12, 8, 20, 0, tzinfo=UTC)
    ten_min_ago_la = (now - timedelta(minutes=10)).astimezone(ZoneInfo("America/Los_Angeles"))
    parsed = parse_origin_departure_to_utc(
        ten_min_ago_la.strftime("%Y-%m-%dT%H:%M"),
        "America/Los_Angeles",
        now_utc=now,
    )
    assert parsed == now - timedelta(minutes=10)


def test_validation_message_names_the_first_invalid_field() -> None:
    """The error message says which field failed instead of a generic sentence."""
    assert (
        summarize_validation_errors({"destination": {"lat": ["Ensure this value is <= 90."]}})
        == "Destination latitude: Ensure this value is <= 90."
    )
    assert summarize_validation_errors({}) == "Invalid request parameters."
    assert summarize_validation_errors(["Bad payload."]) == "Bad payload."


def test_unexpected_crash_returns_json_internal_error(monkeypatch: pytest.MonkeyPatch) -> None:
    """A bug inside a view is a JSON 500 internal_error, never Django's HTML page or a traceback."""

    def _boom(_query: str) -> object:
        """Raise an unexpected error whose text must never reach the client."""
        msg = "secret internals"
        raise RuntimeError(msg)

    monkeypatch.setattr(orchestrator, "geocode_query", _boom)
    response = APIClient().get("/api/geocode", {"q": "Denver"})
    assert response.status_code == status.HTTP_500_INTERNAL_SERVER_ERROR
    body = response.json()
    assert body["error"]["code"] == "internal_error"
    assert "secret" not in body["error"]["message"]
