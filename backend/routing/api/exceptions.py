"""Domain exceptions and consistent JSON error normalization for DRF."""

from __future__ import annotations

import logging
from typing import Any, Final

from rest_framework import status
from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)

GEOCODE_UNAVAILABLE: Final[str] = "geocode_unavailable"
ROUTING_UNAVAILABLE: Final[str] = "routing_unavailable"
WEATHER_UNAVAILABLE: Final[str] = "weather_unavailable"
NO_ROUTE_FOUND: Final[str] = "no_route_found"
PROVIDER_NOT_CONFIGURED: Final[str] = "provider_not_configured"


class DomainError(Exception):
    """Base class for expected domain and upstream errors mapped to HTTP responses."""

    status_code: int = status.HTTP_400_BAD_REQUEST
    error_code: str = "domain_error"

    def __init__(self, message: str, *, code: str | None = None) -> None:
        """Store the user-facing message and, when given, a more specific error code."""
        super().__init__(message)
        self.message = message
        if code is not None:
            self.error_code = code


class InvalidDepartureError(DomainError):
    """Raised when departure_local falls in a DST gap or outside the forecast window."""

    status_code = status.HTTP_400_BAD_REQUEST
    error_code = "invalid_departure"


class SameLocationError(DomainError):
    """Raised when origin and destination are too close together to form a truck route."""

    status_code = status.HTTP_400_BAD_REQUEST
    error_code = "same_location"


class UpstreamRateLimitError(DomainError):
    """Raised when an upstream provider rejects a request with HTTP 429 and no cache exists."""

    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    error_code = "upstream_rate_limited"


class UpstreamServiceError(DomainError):
    """Raised when TomTom or Open-Meteo returns an invalid status or unit contract."""

    status_code = status.HTTP_502_BAD_GATEWAY
    error_code = "upstream_error"


class UpstreamTimeoutError(DomainError):
    """Raised when an outbound HTTP call to TomTom or Open-Meteo times out."""

    status_code = status.HTTP_504_GATEWAY_TIMEOUT
    error_code = "upstream_timeout"


class AiUnavailableError(DomainError):
    """Raised when no AI provider can answer (unconfigured, busy or invalid answer)."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    error_code = "ai_unavailable"


class InvalidAiAnswerError(AiUnavailableError):
    """Raised when a model answered, but its answer cannot be used; another model may do better."""

    def __init__(self) -> None:
        """Use one fixed message, so model text never reaches the user."""
        super().__init__("The AI service returned an answer that could not be used.")


class AnalysisExpiredError(DomainError):
    """Raised when a briefing or answer is requested for an unknown or expired analysis_id."""

    status_code = status.HTTP_404_NOT_FOUND
    error_code = "analysis_expired"


class FeatureNotReadyError(DomainError):
    """Temporary stub exception for unimplemented service endpoints during scaffolding."""

    status_code = status.HTTP_501_NOT_IMPLEMENTED
    error_code = "not_implemented"


def api_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    """Normalize DRF and domain exceptions into a consistent JSON payload."""
    if isinstance(exc, DomainError):
        return Response(
            {
                "error": {
                    "code": exc.error_code,
                    "message": exc.message,
                    "details": None,
                },
            },
            status=exc.status_code,
        )

    response = exception_handler(exc, context)
    if response is None:
        logger.exception("Unhandled error in %s", context.get("view").__class__.__name__)
        return Response(
            {
                "error": {
                    "code": "internal_error",
                    "message": "Something went wrong on the server. Please try again.",
                    "details": None,
                },
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if isinstance(exc, ValidationError):
        return Response(
            {
                "error": {
                    "code": "validation_error",
                    "message": summarize_validation_errors(response.data),
                    "details": response.data,
                },
            },
            status=response.status_code,
        )

    if isinstance(exc, Throttled):
        retry_header = response.headers.get("Retry-After", "")
        wait_sec = int(retry_header) if retry_header.isdigit() else None
        suffix = f" Retry in {wait_sec}s." if wait_sec is not None else ""
        return Response(
            {
                "error": {
                    "code": "rate_limited",
                    "message": f"Request rate limit exceeded.{suffix}",
                    "details": {"retry_after_sec": wait_sec},
                },
            },
            status=status.HTTP_429_TOO_MANY_REQUESTS,
            headers=dict(response.headers.items()),
        )

    detail_msg = (
        str(response.data.get("detail", "Request failed."))
        if isinstance(response.data, dict)
        else "Request failed."
    )
    return Response(
        {
            "error": {
                "code": "api_error",
                "message": detail_msg,
                "details": None,
            },
        },
        status=response.status_code,
    )


_FIELD_LABELS: Final[dict[str, str]] = {
    "origin": "Origin",
    "destination": "Destination",
    "lat": "latitude",
    "lon": "longitude",
    "label": "name",
    "departure_local": "Departure time",
    "load_weight_lb": "Load weight",
    "interval_miles": "Checkpoint interval",
    "apply_hos_breaks": "HOS breaks",
    "demo_storm_mode": "Demo storm mode",
    "q": "Search text",
    "analysis_id": "Analysis ID",
    "question": "Question",
    "text": "Trip description",
    "non_field_errors": "Request",
}


def _first_error(data: object, path: tuple[str, ...]) -> tuple[tuple[str, ...], str] | None:
    """Depth-first search for the first DRF error string and the field path leading to it."""
    if isinstance(data, str):
        return path, data
    if isinstance(data, list):
        for item in data:
            found = _first_error(item, path)
            if found is not None:
                return found
    if isinstance(data, dict):
        for key, value in data.items():
            found = _first_error(value, (*path, str(key)))
            if found is not None:
                return found
    return None


def summarize_validation_errors(data: object) -> str:
    """Turn DRF error details into one readable sentence naming the first invalid field."""
    found = _first_error(data, ())
    if found is None:
        return "Invalid request parameters."
    path, message = found
    field = " ".join(_FIELD_LABELS.get(part, part) for part in path)
    return f"{field}: {message}" if field else message
