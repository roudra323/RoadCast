"""Thin DRF APIView handlers delegating all domain work to pure services."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import asdict

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle
from rest_framework.views import APIView

from routing.api.serializers import (
    AnalyzeRouteRequestSerializer,
    BriefingRequestSerializer,
    GeocodeQuerySerializer,
)
from routing.api.throttles import SCOPE_ANALYZE, SCOPE_BRIEFING, SCOPE_GEOCODE
from routing.services import briefing, orchestrator


class HealthView(APIView):
    """Unthrottled liveness/readiness probe endpoint for Azure Container Apps."""

    throttle_classes: Sequence[type[BaseThrottle]] = ()

    def get(self, _request: Request) -> Response:
        """Return HTTP 200 health confirmation."""
        return Response({"status": "ok"}, status=status.HTTP_200_OK)


class GeocodeView(APIView):
    """Autocomplete geocoding proxy enriched with offline IANA timezones."""

    throttle_scope = SCOPE_GEOCODE

    def get(self, request: Request) -> Response:
        """Validate query string and return geocoded location suggestions."""
        serializer = GeocodeQuerySerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        query = str(serializer.validated_data["q"])
        matches = orchestrator.geocode_query(query)
        return Response(
            {"results": [asdict(match) for match in matches]},
            status=status.HTTP_200_OK,
        )


class AnalyzeRouteView(APIView):
    """Orchestrate truck routing, checkpoint weather, risk ranking, and 0-48h heatmap."""

    throttle_scope = SCOPE_ANALYZE

    def post(self, request: Request) -> Response:
        """Validate trip payload and execute weather-aware route analysis."""
        serializer = AnalyzeRouteRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        include_debug = request.query_params.get("debug") in {"1", "true"}
        command = serializer.to_command(include_debug=include_debug)
        result = orchestrator.analyze_trip(command)
        return Response(
            orchestrator.serialize_trip_result(result),
            status=status.HTTP_200_OK,
        )


class BriefingView(APIView):
    """AI trip briefing narrating a recent analysis; accepts only its analysis_id."""

    throttle_scope = SCOPE_BRIEFING

    def post(self, request: Request) -> Response:
        """Validate the analysis_id and return the cached or newly generated briefing."""
        serializer = BriefingRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = briefing.get_briefing(str(serializer.validated_data["analysis_id"]))
        return Response(
            {
                "analysis_id": result.analysis_id,
                "headline": result.headline,
                "summary": result.summary,
                "watch_outs": list(result.watch_outs),
                "model": result.model,
            },
            status=status.HTTP_200_OK,
        )
