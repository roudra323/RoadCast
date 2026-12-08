"""Tests for DRF API views, strict request serializers, and JSON exception handling."""

from __future__ import annotations

import httpx
import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APIClient

from routing.api.exceptions import UpstreamServiceError, UpstreamTimeoutError, api_exception_handler
from routing.api.serializers import AnalyzeRouteRequestSerializer


@pytest.fixture(autouse=True)
def _clear_django_cache() -> None:
    """Ensure every API test starts with a clean Django cache."""
    cache.clear()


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


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_geocode_endpoint_returns_timezone_enriched_matches_and_caches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GET /api/geocode enriches TomTom matches with offline timezones and caches repeats."""
    call_count = 0

    def _fake_get(
        _self: httpx.Client,
        url: str,
        *,
        params: dict[str, str],
    ) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        assert "Denver" in url
        assert params["key"] == "secret-test-tomtom-key"
        return httpx.Response(
            status_code=200,
            json={
                "results": [
                    {
                        "address": {
                            "freeformAddress": "Denver, CO",
                            "country": "United States",
                        },
                        "position": {"lat": 39.738453, "lon": -104.984853},
                    },
                    {
                        "address": {
                            "freeformAddress": "Denver, CO",
                            "country": "United States",
                        },
                        "position": {"lat": 39.738453, "lon": -104.984853},
                    },
                ],
            },
        )

    monkeypatch.setattr(httpx.Client, "get", _fake_get)
    client = APIClient()

    first = client.get("/api/geocode", {"q": "Denver"})
    second = client.get("/api/geocode", {"q": "Denver"})

    assert first.status_code == status.HTTP_200_OK
    assert second.status_code == status.HTTP_200_OK
    assert call_count == 1
    assert first.json() == {
        "results": [
            {
                "label": "Denver, CO, United States",
                "lat": 39.738453,
                "lon": -104.984853,
                "timezone": "America/Denver",
            },
        ],
    }


@override_settings(TOMTOM_API_KEY="secret-test-tomtom-key")
def test_geocode_endpoint_handles_timeout_and_upstream_error_without_leaking_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Timeouts map to 504, upstream failures map to 502, and API keys never appear in errors."""

    def _raise_timeout(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        req = httpx.Request("GET", f"{url}?key={params['key']}")
        raise httpx.ReadTimeout("timed out", request=req)

    monkeypatch.setattr(httpx.Client, "get", _raise_timeout)
    client = APIClient()
    timeout_res = client.get("/api/geocode", {"q": "Denver"})

    assert timeout_res.status_code == status.HTTP_504_GATEWAY_TIMEOUT
    assert timeout_res.json()["error"]["code"] == "upstream_timeout"
    assert "secret-test-tomtom-key" not in timeout_res.content.decode("utf-8")

    def _return_500(_self: httpx.Client, url: str, *, params: dict[str, str]) -> httpx.Response:
        req = httpx.Request("GET", f"{url}?key={params['key']}")
        return httpx.Response(status_code=500, request=req)

    monkeypatch.setattr(httpx.Client, "get", _return_500)
    error_res = client.get("/api/geocode", {"q": "Chicago"})

    assert error_res.status_code == status.HTTP_502_BAD_GATEWAY
    assert error_res.json()["error"]["code"] == "upstream_error"
    assert "secret-test-tomtom-key" not in error_res.content.decode("utf-8")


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
