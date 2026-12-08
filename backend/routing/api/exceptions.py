"""Domain exceptions and consistent JSON error normalization for DRF."""

from __future__ import annotations

from typing import Any

from rest_framework import status
from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler


class DomainError(Exception):
    """Base class for expected domain and upstream errors mapped to HTTP responses."""

    status_code: int = status.HTTP_400_BAD_REQUEST
    error_code: str = "domain_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class InvalidDepartureError(DomainError):
    """Raised when departure_local falls in a DST gap or outside the forecast window."""

    status_code = status.HTTP_400_BAD_REQUEST
    error_code = "invalid_departure"


class UpstreamRateLimitError(DomainError):
    """Raised when an upstream provider rejects a request with HTTP 429 and no cache exists."""

    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    error_code = "upstream_rate_limited"


class UpstreamServiceError(DomainError):
    """Raised when Azure Maps or Open-Meteo returns an invalid status or unit contract."""

    status_code = status.HTTP_502_BAD_GATEWAY
    error_code = "upstream_error"


class UpstreamTimeoutError(DomainError):
    """Raised when an outbound HTTP call to Azure Maps or Open-Meteo times out."""

    status_code = status.HTTP_504_GATEWAY_TIMEOUT
    error_code = "upstream_timeout"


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
        return None

    if isinstance(exc, ValidationError):
        return Response(
            {
                "error": {
                    "code": "validation_error",
                    "message": "Invalid request parameters.",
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
