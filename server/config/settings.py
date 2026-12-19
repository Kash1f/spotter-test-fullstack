"""
Django settings for the weather-aware truck routing API.

Design notes:
- The service is stateless (no database, users, or sessions), so the admin,
  auth, sessions and messages apps are deliberately not installed.
- All secrets and environment-specific values come from environment
  variables (loaded from server/.env in development). Nothing sensitive is
  hardcoded here.
"""

import importlib.util
import os
from pathlib import Path

from dotenv import load_dotenv

from .caches import build_caches

BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")


def env_list(name: str, default: str = "") -> list[str]:
    """Read a comma-separated environment variable into a clean list."""
    return [item.strip() for item in os.environ.get(name, default).split(",") if item.strip()]


DEBUG = os.environ.get("DJANGO_DEBUG", "false").lower() == "true"

# In production a real key is mandatory. In DEBUG we allow an obviously
# insecure fallback so a fresh clone runs without extra setup.
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "insecure-dev-only-key"
    else:
        raise RuntimeError("DJANGO_SECRET_KEY must be set when DJANGO_DEBUG is not 'true'.")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "drf_spectacular",
    "trips",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
]

# Only the Swagger page (/api/docs/) uses a template, and it ships inside drf-spectacular.
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": ["django.template.context_processors.request"]},  # the debug toolbar needs it
    }
]

# Django Debug Toolbar: development only. It switches on only when DEBUG is true AND the package is
# installed (requirements-dev.txt), so production images, which skip that file, never load it.
if DEBUG and importlib.util.find_spec("debug_toolbar"):
    INSTALLED_APPS += ["debug_toolbar"]
    MIDDLEWARE.insert(1, "debug_toolbar.middleware.DebugToolbarMiddleware")
    INTERNAL_IPS = ["127.0.0.1"]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

# Stateless service: no database.
DATABASES: dict = {}

# CORS: only the configured frontend origins may call the API from a browser.
CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS", "http://localhost:5173")

REST_FRAMEWORK = {
    # No users, so no authentication. UNAUTHENTICATED_USER=None avoids
    # pulling in django.contrib.auth, which we do not install.
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "EXCEPTION_HANDLER": "trips.api_errors.handle_exception",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    # Behind a reverse proxy (nginx in Docker) every request would otherwise look like it comes from
    # the proxy. NUM_PROXIES=1 makes DRF read the real client from the last X-Forwarded-For entry.
    "NUM_PROXIES": int(os.environ["THROTTLE_NUM_PROXIES"]) if os.environ.get("THROTTLE_NUM_PROXIES") else None,
    # Per client address; protects the small Mapbox quota. Counters live in the cache.
    "DEFAULT_THROTTLE_RATES": {
        "analyze": os.environ.get("THROTTLE_ANALYZE", "20/min"),
        "geocode": os.environ.get("THROTTLE_GEOCODE", "60/min"),
    },
}

# Weather responses and rate-limit counters. REDIS_URL set (Docker) -> shared Redis cache;
# empty (plain local run, tests) -> in-process memory. See config/caches.py.
REDIS_URL = os.environ.get("REDIS_URL", "")
CACHES = build_caches(REDIS_URL)

# External API configuration. Tokens come from the environment only.
MAPBOX_ACCESS_TOKEN = os.environ.get("MAPBOX_ACCESS_TOKEN", "")
OPEN_METEO_BASE_URL = os.environ.get("OPEN_METEO_BASE_URL", "https://api.open-meteo.com/v1/forecast")
HTTP_TIMEOUT_SECONDS = float(os.environ.get("HTTP_TIMEOUT_SECONDS", "10"))
WEATHER_CACHE_TTL_SECONDS = int(os.environ.get("WEATHER_CACHE_TTL_SECONDS", "1800"))
# Route lines sent to the browser are simplified to this tolerance (about 100 m).
ROUTE_SIMPLIFY_TOLERANCE_MILES = float(os.environ.get("ROUTE_SIMPLIFY_TOLERANCE_MILES", "0.06"))

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_TZ = True

STATIC_URL = "static/"

SPECTACULAR_SETTINGS = {
    "TITLE": "Spotter weather-aware truck routing API",
    "DESCRIPTION": "Compare up to 3 truck routes for weather risk at the time the truck arrives.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}
