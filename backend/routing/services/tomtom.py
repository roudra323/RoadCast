"""TomTom Search v2 (geocoding) and Routing v1 adapters with server-side caching."""

from __future__ import annotations

import hashlib
from typing import Final
from urllib.parse import quote

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.api.exceptions import (
    GEOCODE_UNAVAILABLE,
    PROVIDER_NOT_CONFIGURED,
    UpstreamRateLimitError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)
from routing.services.timezones import resolve_timezone
from routing.services.tomtom_routing import compute_gross_weight_kg, fetch_truck_routes
from routing.types import GeocodeMatch

__all__ = [
    "coerce_coord",
    "compute_gross_weight_kg",
    "fetch_truck_routes",
    "get_tomtom_api_key",
    "search_places",
]

TOMTOM_SEARCH_BASE_URL: Final[str] = "https://api.tomtom.com/search/2/search"
GEOCODE_RESULT_LIMIT: Final[int] = 6


def get_tomtom_api_key() -> str:
    """Return the configured TomTom API key or raise UpstreamServiceError."""
    api_key = str(getattr(settings, "TOMTOM_API_KEY", "")).strip()
    if not api_key:
        msg = "Routing/geocoding provider key is not configured on the server."
        raise UpstreamServiceError(msg, code=PROVIDER_NOT_CONFIGURED)
    return api_key


def _geocode_cache_key(normalized_query: str) -> str:
    """Build a collision-free cache key for a normalized geocoding query."""
    digest = hashlib.sha256(normalized_query.lower().encode("utf-8")).hexdigest()[:24]
    return f"geocode:v1:{digest}"


def coerce_coord(value: object) -> float | None:
    """Safely parse a numeric coordinate while rejecting booleans and non-numbers."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def _build_match_label(address: dict[object, object], poi: object) -> str:
    """Format a concise place label with country suffix when helpful."""
    freeform = str(address.get("freeformAddress", "")).strip()
    country = str(address.get("country", "")).strip()
    poi_name = str(poi.get("name", "")).strip() if isinstance(poi, dict) else ""

    if not freeform and not poi_name:
        return ""
    if poi_name and freeform and poi_name.lower() not in freeform.lower():
        base = f"{poi_name}, {freeform}"
    else:
        base = freeform or poi_name

    if country and country.lower() not in base.lower():
        return f"{base}, {country}"
    return base


def _parse_single_result(item: object) -> GeocodeMatch | None:
    """Parse one TomTom search result item into a timezone-enriched GeocodeMatch."""
    if not isinstance(item, dict):
        return None
    address = item.get("address")
    position = item.get("position")
    if not isinstance(address, dict) or not isinstance(position, dict):
        return None

    lat = coerce_coord(position.get("lat"))
    lon = coerce_coord(position.get("lon"))
    if lat is None or lon is None or not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return None

    label = _build_match_label(address, item.get("poi"))
    if not label:
        return None

    return GeocodeMatch(
        label=label,
        lat=lat,
        lon=lon,
        timezone=resolve_timezone(lat=lat, lon=lon),
    )


def _parse_search_results(payload: object) -> tuple[GeocodeMatch, ...]:
    """Validate TomTom Search API response structure and deduplicate matches."""
    if not isinstance(payload, dict):
        msg = "Unexpected response structure from TomTom Search API."
        raise UpstreamServiceError(msg, code=GEOCODE_UNAVAILABLE)
    raw_results = payload.get("results")
    if not isinstance(raw_results, list):
        msg = "Unexpected response structure from TomTom Search API."
        raise UpstreamServiceError(msg, code=GEOCODE_UNAVAILABLE)

    matches: list[GeocodeMatch] = []
    seen: set[tuple[str, float, float]] = set()
    for item in raw_results:
        match = _parse_single_result(item)
        if match is None:
            continue
        dedupe_key = (match.label.lower(), round(match.lat, 3), round(match.lon, 3))
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)
        matches.append(match)
    return tuple(matches)


def _fetch_tomtom_search_payload(cleaned_query: str, api_key: str) -> object:
    """Execute bounded HTTP GET against TomTom Search v2 without leaking credentials in errors."""
    encoded_query = quote(cleaned_query, safe="")
    url = f"{TOMTOM_SEARCH_BASE_URL}/{encoded_query}.json"
    timeout = httpx.Timeout(
        connect=float(getattr(settings, "HTTP_CONNECT_TIMEOUT_SEC", 5.0)),
        read=float(getattr(settings, "HTTP_READ_TIMEOUT_SEC", 25.0)),
        write=5.0,
        pool=5.0,
    )
    params = {
        "key": api_key,
        "limit": str(GEOCODE_RESULT_LIMIT),
        "typeahead": "true",
        "language": "en-US",
    }

    try:
        with httpx.Client(timeout=timeout) as client:
            response = client.get(url, params=params)
    except httpx.TimeoutException:
        msg = "Location search timed out."
        raise UpstreamTimeoutError(msg, code=GEOCODE_UNAVAILABLE) from None
    except httpx.HTTPError:
        msg = "Unable to reach location search provider."
        raise UpstreamServiceError(msg, code=GEOCODE_UNAVAILABLE) from None

    if response.status_code == 429:
        msg = "Location search rate limit reached."
        raise UpstreamRateLimitError(msg)
    if response.status_code != 200:
        msg = f"Location search failed with HTTP {response.status_code}."
        raise UpstreamServiceError(msg, code=GEOCODE_UNAVAILABLE)

    try:
        return response.json()
    except ValueError:
        msg = "Invalid JSON from location search provider."
        raise UpstreamServiceError(msg, code=GEOCODE_UNAVAILABLE) from None


def search_places(query: str) -> tuple[GeocodeMatch, ...]:
    """Search places via TomTom Search v2 with server-side caching and offline timezones."""
    cleaned = " ".join(query.strip().split())
    if len(cleaned) < 2:
        return ()

    cache_key = _geocode_cache_key(cleaned)
    cached = cache.get(cache_key)
    if isinstance(cached, list | tuple) and all(isinstance(m, GeocodeMatch) for m in cached):
        return tuple(cached)

    api_key = get_tomtom_api_key()
    payload = _fetch_tomtom_search_payload(cleaned, api_key)
    matches = _parse_search_results(payload)
    ttl_sec = int(getattr(settings, "GEOCODE_CACHE_TTL_SEC", 3600))
    cache.set(cache_key, matches, timeout=ttl_sec)
    return matches
