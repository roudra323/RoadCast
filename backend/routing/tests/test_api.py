"""Tests for DRF API views, strict request serializers, and JSON exception handling."""

from __future__ import annotations

import pytest
from rest_framework import status
from rest_framework.test import APIClient

from routing.api.exceptions import UpstreamServiceError, UpstreamTimeoutError, api_exception_handler
from routing.api.serializers import AnalyzeRouteRequestSerializer


def _valid_analyze_payload() -> dict[str, object]:
    """Return a valid baseline POST /api/routes/analyze payload."""
    return {
        "origin": {"lat": 34.0522, "lon": -118.2437, "label": "Los Angeles, CA"},
        "destination": {"lat": 39.7392, "lon": -104.9903, "label": "Denver, CO"},
        "departure_local": "2026-12-08T08:00",
        "load_weight_lb": 42000,
        "interval_miles": 25,
        "apply_hos_breaks": False,
        "demo_storm_mode": False,
    }


def test_health_endpoint_returns_ok() -> None:
    """GET /api/health returns 200 {'status': 'ok'} for container probes."""
    client = APIClient()
    response = client.get("/api/health")

    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {"status": "ok"}


def test_analyze_serializer_builds_immutable_command() -> None:
    """Valid payload deserializes cleanly into a frozen AnalyzeTripCommand."""
    serializer = AnalyzeRouteRequestSerializer(data=_valid_analyze_payload())
    assert serializer.is_valid(), serializer.errors

    command = serializer.to_command(include_debug=True)
    assert command.origin.label == "Los Angeles, CA"
    assert command.destination.label == "Denver, CO"
    assert command.load_weight_lb == 42000
    assert command.interval_miles == 25
    assert command.include_debug is True


@pytest.mark.parametrize(
    ("field_override", "expected_field"),
    [
        ({"load_weight_lb": -1}, "load_weight_lb"),
        ({"load_weight_lb": 150_001}, "load_weight_lb"),
        ({"interval_miles": 15}, "interval_miles"),
        ({"departure_local": "2026-12-08T08:00:00Z"}, "departure_local"),
        ({"departure_local": "2026-12-08T08:00+06:00"}, "departure_local"),
        ({"origin": {"lat": 95.0, "lon": -118.24, "label": "Invalid Lat"}}, "origin"),
        ({"destination": {"lat": 39.73, "lon": -185.0, "label": "Invalid Lon"}}, "destination"),
    ],
)
def test_analyze_serializer_rejects_out_of_bounds_inputs(
    field_override: dict[str, object],
    expected_field: str,
) -> None:
    """Out-of-bounds coordinates, weights, intervals, and browser-offset timestamps fail fast."""
    payload = {**_valid_analyze_payload(), **field_override}
    serializer = AnalyzeRouteRequestSerializer(data=payload)

    assert not serializer.is_valid()
    assert expected_field in serializer.errors


def test_geocode_endpoint_rejects_missing_query() -> None:
    """GET /api/geocode without ?q= returns normalized 400 validation_error JSON."""
    client = APIClient()
    response = client.get("/api/geocode")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    assert "q" in body["error"]["details"]


def test_exception_handler_maps_upstream_errors_to_502_and_504() -> None:
    """Domain upstream errors map deterministically to 502/504 JSON envelopes."""
    bad_gateway = api_exception_handler(UpstreamServiceError("Unexpected units."), {})
    gateway_timeout = api_exception_handler(UpstreamTimeoutError("Open-Meteo timed out."), {})

    assert bad_gateway is not None
    assert bad_gateway.status_code == status.HTTP_502_BAD_GATEWAY
    assert bad_gateway.data == {
        "error": {
            "code": "upstream_error",
            "message": "Unexpected units.",
            "details": None,
        },
    }

    assert gateway_timeout is not None
    assert gateway_timeout.status_code == status.HTTP_504_GATEWAY_TIMEOUT
    assert gateway_timeout.data == {
        "error": {
            "code": "upstream_timeout",
            "message": "Open-Meteo timed out.",
            "details": None,
        },
    }
