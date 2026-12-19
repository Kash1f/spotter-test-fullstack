"""Real-network smoke test for Open-Meteo. Run on demand: pytest -m integration

Open-Meteo needs no key. Kept to two small requests.
"""

from datetime import datetime, timedelta, timezone

import pytest
from django.conf import settings
from django.core.cache import cache

from trips.domain.models import Coordinate
from trips.services.clients.http import build_session
from trips.services.clients.open_meteo import MAX_DAYS_AHEAD, OpenMeteoClient

pytestmark = pytest.mark.integration

DALLAS = Coordinate(32.7767, -96.7970)
OKC = Coordinate(35.4676, -97.5164)
DENVER = Coordinate(39.7392, -104.9903)


def real_client():
    cache.clear()
    return OpenMeteoClient(
        base_url=settings.OPEN_METEO_BASE_URL,
        session=build_session(),
        timeout=settings.HTTP_TIMEOUT_SECONDS,
        cache=cache,
        ttl_seconds=60,
    )


def test_three_points_return_sane_values_in_spec_units():
    now = datetime.now(timezone.utc)
    result = real_client().fetch_hourly([DALLAS, OKC, DENVER], now, now + timedelta(hours=3))
    assert len(result) == 3
    for series in result:
        assert 3 <= len(series) <= 5  # 3-4 hourly points depending on rounding
        for sample in series.values():
            assert 0 <= sample.wind_mph < 150  # mph, not km/h-scale nonsense
            assert 0 <= sample.rain_in_per_hr < 5
            assert 0 <= sample.snow_in_per_hr < 5


def test_window_at_the_clamped_forecast_edge_is_accepted():
    now = datetime.now(timezone.utc)
    edge = now + timedelta(days=MAX_DAYS_AHEAD)
    result = real_client().fetch_hourly([DALLAS], edge - timedelta(hours=2), edge + timedelta(days=5))
    assert len(result) == 1
    assert len(result[0]) >= 1
