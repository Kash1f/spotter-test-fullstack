"""Builds the provider clients from settings, so views do not wire them.

Tests replace these two functions with fakes.
"""

from __future__ import annotations

from functools import lru_cache

from django.conf import settings
from django.core.cache import cache

from .clients.http import build_session
from .clients.mapbox import MapboxClient
from .clients.open_meteo import OpenMeteoClient


@lru_cache(maxsize=1)
def _session():
    return build_session()


def get_mapbox_client() -> MapboxClient:
    return MapboxClient(settings.MAPBOX_ACCESS_TOKEN, _session(), settings.HTTP_TIMEOUT_SECONDS)


def get_weather_client() -> OpenMeteoClient:
    return OpenMeteoClient(
        base_url=settings.OPEN_METEO_BASE_URL,
        session=_session(),
        timeout=settings.HTTP_TIMEOUT_SECONDS,
        cache=cache,
        ttl_seconds=settings.WEATHER_CACHE_TTL_SECONDS,
    )
