"""Root URL configuration for RoadCast backend."""

from django.urls import URLPattern, URLResolver, include, path

urlpatterns: list[URLPattern | URLResolver] = [
    path("api/", include("routing.api.urls")),
]
