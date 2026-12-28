"""Strict DRF request and response serializers for RoadCast endpoints."""

from __future__ import annotations

from typing import Any, cast

from rest_framework import serializers

from routing.api.exceptions import SameLocationError
from routing.services.geospatial import haversine_miles
from routing.types import (
    MAX_CARGO_LOAD_WEIGHT_LB,
    VALID_INTERVAL_MILES,
    AnalyzeTripCommand,
    IntervalMiles,
    LatLon,
    LocationInput,
)

MIN_TRIP_DISTANCE_MILES: float = 1.0
MIN_AI_TEXT_CHARS: int = 3
MAX_AI_TEXT_CHARS: int = 300


class GeocodeQuerySerializer(serializers.Serializer[dict[str, object]]):
    """Validate GET /api/geocode query parameters."""

    q = serializers.CharField(min_length=2, max_length=200, trim_whitespace=True)


class LocationPointSerializer(serializers.Serializer[dict[str, object]]):
    """Validate geographic coordinates and human-readable place label."""

    lat = serializers.FloatField(min_value=-90.0, max_value=90.0)
    lon = serializers.FloatField(min_value=-180.0, max_value=180.0)

    def get_fields(self) -> dict[str, serializers.Field[Any, Any, Any, Any]]:
        """Attach the 'label' field without shadowing DRF's base Field.label property."""
        fields = super().get_fields()
        fields["label"] = serializers.CharField(
            min_length=1,
            max_length=255,
            trim_whitespace=True,
        )
        return fields


class BriefingRequestSerializer(serializers.Serializer[dict[str, object]]):
    """Validate POST /api/routes/briefing: only an analysis_id, never free text."""

    analysis_id = serializers.UUIDField()


class TripQuestionRequestSerializer(serializers.Serializer[dict[str, object]]):
    """Validate POST /api/routes/ask: one short question about a recent analysis."""

    analysis_id = serializers.UUIDField()
    question = serializers.CharField(
        min_length=MIN_AI_TEXT_CHARS, max_length=MAX_AI_TEXT_CHARS, trim_whitespace=True
    )


class TripParseRequestSerializer(serializers.Serializer[dict[str, object]]):
    """Validate POST /api/trips/parse: one short trip description."""

    text = serializers.CharField(
        min_length=MIN_AI_TEXT_CHARS, max_length=MAX_AI_TEXT_CHARS, trim_whitespace=True
    )


class AnalyzeRouteRequestSerializer(serializers.Serializer[dict[str, object]]):
    """Validate POST /api/routes/analyze payload and build an immutable command."""

    origin = LocationPointSerializer()
    destination = LocationPointSerializer()
    departure_local = serializers.RegexField(
        regex=r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$",
        error_messages={
            "invalid": (
                "departure_local must be a raw timezone-naive ISO string "
                "formatted as YYYY-MM-DDTHH:mm (do not append 'Z' or browser offset)."
            ),
        },
    )
    load_weight_lb = serializers.IntegerField(min_value=0, max_value=MAX_CARGO_LOAD_WEIGHT_LB)
    interval_miles = serializers.ChoiceField(choices=list(VALID_INTERVAL_MILES))
    apply_hos_breaks = serializers.BooleanField(default=False)
    demo_storm_mode = serializers.BooleanField(default=False)

    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        """Reject trips whose endpoints are effectively the same place (no route to analyze)."""
        origin = cast("dict[str, float]", attrs["origin"])
        destination = cast("dict[str, float]", attrs["destination"])
        gap_miles = haversine_miles(
            LatLon(origin["lat"], origin["lon"]),
            LatLon(destination["lat"], destination["lon"]),
        )
        if gap_miles < MIN_TRIP_DISTANCE_MILES:
            msg = (
                "Origin and destination are the same place (under 1 mile apart). "
                "Choose a different destination."
            )
            raise SameLocationError(msg)
        return attrs

    def to_command(self, *, include_debug: bool) -> AnalyzeTripCommand:
        """Convert validated serializer data into an immutable AnalyzeTripCommand."""
        data = self.validated_data
        origin_raw = cast("dict[str, object]", data["origin"])
        dest_raw = cast("dict[str, object]", data["destination"])
        interval = cast("IntervalMiles", int(cast("int", data["interval_miles"])))
        return AnalyzeTripCommand(
            origin=LocationInput(
                lat=float(cast("float", origin_raw["lat"])),
                lon=float(cast("float", origin_raw["lon"])),
                label=str(origin_raw["label"]),
            ),
            destination=LocationInput(
                lat=float(cast("float", dest_raw["lat"])),
                lon=float(cast("float", dest_raw["lon"])),
                label=str(dest_raw["label"]),
            ),
            departure_local=str(data["departure_local"]),
            load_weight_lb=int(cast("int", data["load_weight_lb"])),
            interval_miles=interval,
            apply_hos_breaks=bool(data["apply_hos_breaks"]),
            demo_storm_mode=bool(data["demo_storm_mode"]),
            include_debug=include_debug,
        )
