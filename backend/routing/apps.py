"""Django AppConfig for the routing domain."""

from django.apps import AppConfig


class RoutingConfig(AppConfig):
    """Configuration for the Weather-Aware Truck Routing app."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "routing"
