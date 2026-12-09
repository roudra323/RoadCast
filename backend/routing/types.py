"""Immutable domain value objects and data transfer structures for RoadCast."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import IntEnum
from typing import Literal

type IntervalMiles = Literal[10, 25, 50]
type HeatmapStatus = Literal["ok", "temporarily_unavailable"]
type WeatherMetric = Literal["wind", "rain", "snow"]


class RiskTier(IntEnum):
    """Ordered severity tiers used across checkpoint and corridor scoring."""

    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5

    @property
    def label(self) -> str:
        """Return the human-readable assessment label for this risk tier."""
        labels: dict[RiskTier, str] = {
            RiskTier.LOW: "Low",
            RiskTier.MODERATE: "Moderate",
            RiskTier.HIGH: "High",
            RiskTier.SEVERE: "Severe",
            RiskTier.NO_TRAVEL: "No Travel",
        }
        return labels[self]


@dataclass(frozen=True, slots=True)
class LatLon:
    """Geographic coordinate pair in decimal degrees (WGS84)."""

    lat: float
    lon: float


@dataclass(frozen=True, slots=True)
class LocationInput:
    """Validated origin or destination point supplied by the client."""

    lat: float
    lon: float
    label: str


@dataclass(frozen=True, slots=True)
class GeocodeMatch:
    """Normalized geocoding suggestion enriched with an offline IANA timezone."""

    label: str
    lat: float
    lon: float
    timezone: str


@dataclass(frozen=True, slots=True)
class WeatherReading:
    """Imperial weather measurements aligned to a checkpoint's arrival window."""

    wind_mph: float
    wind_gusts_mph: float
    rain_in_hr: float
    snow_in_hr: float


@dataclass(frozen=True, slots=True)
class CheckpointEvaluation:
    """Evaluated checkpoint along a candidate truck route."""

    index: int
    mile_marker: float
    segment_miles: float
    lat: float
    lon: float
    elapsed_sec: int
    eta_utc: datetime
    local_tz: str
    forecast_available: bool
    stale: bool
    weather: WeatherReading | None
    risk_level: RiskTier | None
    risk_label: str | None
    trigger_reason: str | None
    # Hazards that set risk_level (several on a tie); empty when Low or unforecast.
    trigger_metrics: tuple[WeatherMetric, ...] = ()


@dataclass(frozen=True, slots=True)
class RouteMetrics:
    """Aggregated mileage and forecast-covered risk summary for one route."""

    no_travel_miles: float
    severe_miles: float
    high_miles: float
    moderate_miles: float
    low_miles: float
    avg_risk: float | None
    forecast_coverage_pct: float


@dataclass(frozen=True, slots=True)
class EvaluatedRoute:
    """Ranked candidate truck route with simplified display geometry and checkpoints."""

    route_id: str
    rank: int
    is_recommended: bool
    is_detour_fallback: bool
    label: str
    distance_miles: float
    travel_time_sec: int
    arrival_utc: datetime
    coordinates_lon_lat: tuple[tuple[float, float], ...]
    metrics: RouteMetrics
    checkpoints: tuple[CheckpointEvaluation, ...]


@dataclass(frozen=True, slots=True)
class HeatmapPointSeries:
    """49-hour weather and precomputed risk series for a single 0.1-deg corridor cell."""

    lat: float
    lon: float
    risk: tuple[int, ...]
    wind: tuple[float, ...]
    rain: tuple[float, ...]
    snow: tuple[float, ...]


@dataclass(frozen=True, slots=True)
class HeatmapPayload:
    """0-48 hour corridor weather tensor anchored at floored departure hour."""

    status: HeatmapStatus
    base_utc: datetime
    hours: int
    grid_step_deg: float
    points: tuple[HeatmapPointSeries, ...]


@dataclass(frozen=True, slots=True)
class DebugTelemetry:
    """Optional cache and upstream call diagnostics exposed behind ?debug=1."""

    cache_backend: str
    route_cache_hit: bool
    open_meteo_locations: int
    weather_cache_hits: int
    weather_cache_misses: int
    stale_cells_served: int


@dataclass(frozen=True, slots=True)
class AnalyzeTripCommand:
    """Validated command passed from the DRF boundary to the trip orchestrator."""

    origin: LocationInput
    destination: LocationInput
    departure_local: str
    load_weight_lb: int
    interval_miles: IntervalMiles
    apply_hos_breaks: bool
    demo_storm_mode: bool
    include_debug: bool


@dataclass(frozen=True, slots=True)
class AnalyzeTripResult:
    """Complete orchestrated trip analysis returned to the API boundary."""

    departure_utc: datetime
    origin_tz: str
    destination_tz: str
    routes_requested: int
    routes_found: int
    route_notice: str | None
    delay_recommended: bool
    hos_applied: bool
    stale_weather_used: bool
    recommended_route_id: str
    recommendation_reason: str
    routes: tuple[EvaluatedRoute, ...]
    heatmap: HeatmapPayload
    debug: DebugTelemetry | None
    # Short-lived handle for POST /api/routes/briefing; set once the facts are cached.
    analysis_id: str | None = None


@dataclass(frozen=True, slots=True)
class RouteStepBoundary:
    """Cumulative vertex, road offset (meters), and driving time (sec) from routing guidance."""

    point_index: int
    route_offset_meters: float
    travel_time_sec: float


@dataclass(frozen=True, slots=True)
class SampledCheckpoint:
    """Geometric checkpoint sampled along a full-detail polyline prior to weather lookup."""

    index: int
    mile_marker: float
    segment_miles: float
    lat: float
    lon: float
    driving_sec: int
    elapsed_sec: int
    eta_utc: datetime
    local_tz: str


@dataclass(frozen=True, slots=True)
class UnrankedRoute:
    """Evaluated route candidate prior to multi-route lexicographic ranking."""

    route_id: str
    is_detour_fallback: bool
    label: str
    distance_miles: float
    travel_time_sec: int
    arrival_utc: datetime
    coordinates_lon_lat: tuple[tuple[float, float], ...]
    metrics: RouteMetrics
    checkpoints: tuple[CheckpointEvaluation, ...]


@dataclass(frozen=True, slots=True)
class HourlyCellForecast:
    """Normalized UTC hourly weather series for a single 0.1-degree spatial cell."""

    lat_cell: float
    lon_cell: float
    stale: bool
    times_unix: tuple[int, ...]
    wind_mph: tuple[float, ...]
    wind_gusts_mph: tuple[float, ...]
    rain_in_hr: tuple[float, ...]
    snow_in_hr: tuple[float, ...]


@dataclass(frozen=True, slots=True)
class RawTomTomRoute:
    """Normalized unranked truck route parsed from TomTom Routing v1."""

    route_id: str
    label: str
    is_detour_fallback: bool
    distance_miles: float
    driving_time_sec: int
    points: tuple[LatLon, ...]
    step_boundaries: tuple[RouteStepBoundary, ...]


@dataclass(frozen=True, slots=True)
class RouteFetchOutcome:
    """Result of fetching up to 3 truck routes with exact-weight caching and detour fallback."""

    routes: tuple[RawTomTomRoute, ...]
    route_notice: str | None
    cache_hit: bool


@dataclass(frozen=True, slots=True)
class WeatherBatchOutcome:
    """Result of unified 0.1-deg cell weather fetching across cache and Open-Meteo."""

    forecasts_by_cell: dict[tuple[float, float], HourlyCellForecast]
    open_meteo_locations: int
    cache_hits: int
    cache_misses: int
    stale_cells_served: int
    heatmap_quota_skipped: bool


@dataclass(frozen=True, slots=True)
class AiAnswer:
    """Parsed JSON answer from an AI provider and the model id that produced it."""

    payload: object
    model: str
