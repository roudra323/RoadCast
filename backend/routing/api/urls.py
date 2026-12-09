"""URL routes for RoadCast /api/* endpoints."""

from django.urls import URLPattern, path

from routing.api.views import AnalyzeRouteView, BriefingView, GeocodeView, HealthView

urlpatterns: list[URLPattern] = [
    path("health", HealthView.as_view(), name="api-health"),
    path("geocode", GeocodeView.as_view(), name="api-geocode"),
    path("routes/analyze", AnalyzeRouteView.as_view(), name="api-routes-analyze"),
    path("routes/briefing", BriefingView.as_view(), name="api-routes-briefing"),
]
