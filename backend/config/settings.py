"""Django settings for RoadCast (Weather-Aware Truck Routing) backend."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from django.core.exceptions import ImproperlyConfigured

BASE_DIR: Path = Path(__file__).resolve().parent.parent


def _load_dotenv_file(dotenv_path: Path) -> None:
    """Load key=value pairs from a local .env file without overriding existing env vars."""
    if not dotenv_path.is_file():
        return
    for raw_line in dotenv_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        cleaned_key = key.strip()
        cleaned_value = value.strip().strip("'").strip('"')
        if cleaned_key:
            os.environ.setdefault(cleaned_key, cleaned_value)


def _split_csv_env(name: str, default: list[str]) -> list[str]:
    """Parse a comma-separated environment variable into a stripped string list."""
    raw = os.getenv(name)
    if raw is None:
        return default
    return [item.strip() for item in raw.split(",") if item.strip()]


_load_dotenv_file(BASE_DIR / ".env")

DJANGO_ENV: str = os.getenv("DJANGO_ENV", "development").strip().lower()
IS_PRODUCTION: bool = DJANGO_ENV == "production"

_default_debug = "false" if IS_PRODUCTION else "true"
DEBUG: bool = os.getenv("DJANGO_DEBUG", _default_debug).lower() in {"1", "true", "yes"}

_env_secret_key = os.getenv("DJANGO_SECRET_KEY", "").strip()
if IS_PRODUCTION and not _env_secret_key:
    msg = "DJANGO_SECRET_KEY environment variable must be set when DJANGO_ENV=production."
    raise ImproperlyConfigured(msg)

SECRET_KEY: str = _env_secret_key or "local-dev-only-insecure-secret-key-change-in-prod"

ALLOWED_HOSTS: list[str] = _split_csv_env(
    "DJANGO_ALLOWED_HOSTS",
    default=[] if IS_PRODUCTION else ["localhost", "127.0.0.1", "[::1]", "testserver"],
)

if IS_PRODUCTION and not ALLOWED_HOSTS:
    msg = "DJANGO_ALLOWED_HOSTS must be configured when DJANGO_ENV=production."
    raise ImproperlyConfigured(msg)

INSTALLED_APPS: list[str] = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "routing.apps.RoutingConfig",
]

MIDDLEWARE: list[str] = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.gzip.GZipMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF: str = "config.urls"

TEMPLATES: list[dict[str, Any]] = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
            ],
        },
    },
]

WSGI_APPLICATION: str = "config.wsgi.application"
ASGI_APPLICATION: str = "config.asgi.application"

# Stateless service architecture; SQLite configured only for Django test runner compatibility.
DATABASES: dict[str, dict[str, Any]] = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    },
}

# Dual-mode cache: Redis via Docker Compose locally; LocMemCache on single-replica ACA.
CACHE_TTL_SEC: int = 21600  # 6 hours (supports 30-min fresh + 6-hour stale fallback)
REDIS_URL: str = os.getenv("REDIS_URL", "").strip()

if REDIS_URL:
    CACHES: dict[str, dict[str, Any]] = {
        "default": {
            "BACKEND": "django_redis.cache.RedisCache",
            "LOCATION": REDIS_URL,
            "OPTIONS": {
                "CLIENT_CLASS": "django_redis.client.DefaultClient",
                "IGNORE_EXCEPTIONS": True,
            },
            "TIMEOUT": CACHE_TTL_SEC,
        },
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "weather-truck-routing-cache",
            "TIMEOUT": CACHE_TTL_SEC,
            "OPTIONS": {
                "MAX_ENTRIES": 20000,
            },
        },
    }

# Strict CORS policy (never wildcard '*' in production)
CORS_ALLOW_ALL_ORIGINS: bool = False
CORS_ALLOWED_ORIGINS: list[str] = _split_csv_env(
    "CORS_ALLOWED_ORIGINS",
    default=["http://localhost:5173", "http://127.0.0.1:5173"] if DEBUG else [],
)

REST_FRAMEWORK: dict[str, Any] = {
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
    ],
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.AllowAny",
    ],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "analyze": os.getenv("THROTTLE_RATE_ANALYZE", "10/min"),
        "geocode": os.getenv("THROTTLE_RATE_GEOCODE", "60/min"),
        "briefing": os.getenv("THROTTLE_RATE_BRIEFING", "10/min"),
        "ask": os.getenv("THROTTLE_RATE_ASK", "10/min"),
        "trip_parse": os.getenv("THROTTLE_RATE_TRIP_PARSE", "10/min"),
    },
    "NUM_PROXIES": int(os.getenv("DRF_NUM_PROXIES", "1")),
    "EXCEPTION_HANDLER": "routing.api.exceptions.api_exception_handler",
}

LANGUAGE_CODE: str = "en-us"
TIME_ZONE: str = "UTC"
USE_I18N: bool = True
USE_TZ: bool = True

STATIC_URL: str = "static/"
DEFAULT_AUTO_FIELD: str = "django.db.models.BigAutoField"

# Domain & outbound HTTP adapter configuration (explicit physical units)
TOMTOM_API_KEY: str = os.getenv("TOMTOM_API_KEY", "").strip()
TRUCK_TARE_WEIGHT_LB: int = int(os.getenv("TRUCK_TARE_WEIGHT_LB", "35000"))
HTTP_CONNECT_TIMEOUT_SEC: float = float(os.getenv("HTTP_CONNECT_TIMEOUT_SEC", "5.0"))
HTTP_READ_TIMEOUT_SEC: float = float(os.getenv("HTTP_READ_TIMEOUT_SEC", "25.0"))
GEOCODE_CACHE_TTL_SEC: int = int(os.getenv("GEOCODE_CACHE_TTL_SEC", "3600"))
ROUTE_CACHE_TTL_SEC: int = int(os.getenv("ROUTE_CACHE_TTL_SEC", "1800"))
WEATHER_FRESH_WINDOW_SEC: int = 1800  # 30 minutes
OPEN_METEO_MAX_LOCATIONS_PER_MIN: int = int(
    os.getenv("OPEN_METEO_MAX_LOCATIONS_PER_MIN", "480"),
)

# AI trip briefing (Gemini). Server-side only; the feature is off when no keys are set.
# One key per Google Cloud project; models are tried best-first, then across projects.
# OpenRouter, tried before Gemini. Free models only; the key stays server-side.
OPENROUTER_API_KEY: str = os.getenv("OPENROUTER_API_KEY", "")
OPENROUTER_MODELS: list[str] = _split_csv_env("OPENROUTER_MODELS", default=[])
GEMINI_API_KEYS: list[str] = _split_csv_env("GEMINI_API_KEYS", default=[])
GEMINI_MODELS: list[str] = _split_csv_env("GEMINI_MODELS", default=[])
# Longest wait for one OpenRouter model, then for one Gemini model. Gemini answers in a few
# seconds, so its shorter limit leaves time for the next model when one hangs.
GEMINI_TIMEOUT_SEC: float = float(os.getenv("GEMINI_TIMEOUT_SEC", "20.0"))
GEMINI_ATTEMPT_TIMEOUT_SEC: float = float(os.getenv("GEMINI_ATTEMPT_TIMEOUT_SEC", "5.0"))
GEMINI_COOLDOWN_SEC: int = int(os.getenv("GEMINI_COOLDOWN_SEC", "60"))
# Whole fallback chain must finish before the frontend's 30 s request timeout.
GEMINI_TOTAL_BUDGET_SEC: float = float(os.getenv("GEMINI_TOTAL_BUDGET_SEC", "25.0"))
BRIEFING_CACHE_TTL_SEC: int = int(os.getenv("BRIEFING_CACHE_TTL_SEC", "1800"))
