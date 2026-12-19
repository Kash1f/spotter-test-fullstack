"""Real-network smoke test for Mapbox. Run on demand: pytest -m integration

Skipped when MAPBOX_ACCESS_TOKEN is not set. The free quota is limited, so
this makes exactly TWO requests per run (one geocode, one directions) and
shares the directions result between assertions. Prints facts (never the token).
"""

import pytest
from django.conf import settings

from trips.domain.checkpoints import generate_checkpoints
from trips.domain.models import Coordinate
from trips.services.clients.http import build_session
from trips.services.clients.mapbox import MapboxClient

from datetime import datetime, timezone

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not settings.MAPBOX_ACCESS_TOKEN, reason="MAPBOX_ACCESS_TOKEN is not set"),
]

DALLAS = Coordinate(32.7767, -96.7970)
DENVER = Coordinate(39.7392, -104.9903)


@pytest.fixture(scope="module")
def client():
    return MapboxClient(settings.MAPBOX_ACCESS_TOKEN, build_session(), settings.HTTP_TIMEOUT_SECONDS)


@pytest.fixture(scope="module")
def routes(client):
    # 80,000 lb also proves Mapbox accepts our max_weight parameter.
    return client.get_routes(DALLAS, DENVER, 80_000)


def test_geocode_dallas_lands_near_dallas(client):
    places = client.geocode("Dallas, TX", limit=3)
    assert places
    top = places[0].coordinate
    print(f"\n[geocode] top result: {places[0].label!r} -> {top}")
    assert abs(top.lat - 32.78) < 0.5 and abs(top.lon - (-96.80)) < 0.5


def test_dallas_to_denver_returns_one_to_three_plausible_routes(routes):
    print(f"\n[directions] {len(routes)} route(s)")
    for i, r in enumerate(routes):
        print(
            f"  route {i}: {r.distance_miles:.0f} mi, {r.duration_s / 3600:.1f} h, "
            f"{len(r.coordinates)} points, segment durations: "
            f"{'yes' if r.segment_durations_s is not None else 'NO (fallback)'}"
        )
    assert 1 <= len(routes) <= 3
    for r in routes:
        assert 600 < r.distance_miles < 1100  # Dallas-Denver is roughly 800 road miles
        assert r.duration_s > 3600


def test_segment_durations_line_up_with_geometry(routes):
    for r in routes:
        assert r.segment_durations_s is not None, "annotation length did not match geometry"
        assert len(r.segment_durations_s) == len(r.coordinates) - 1
        # Segment times should add up to the route duration (small rounding allowed).
        assert sum(r.segment_durations_s) == pytest.approx(r.duration_s, rel=0.02)


def test_real_route_feeds_the_domain_checkpoints(routes):
    departure = datetime(2026, 12, 21, 8, 0, tzinfo=timezone.utc)
    checkpoints = generate_checkpoints(routes[0], departure, 25)
    print(f"\n[checkpoints] {len(checkpoints)} checkpoints at 25 mi; last ETA {checkpoints[-1].eta:%Y-%m-%d %H:%M} UTC")
    assert checkpoints[0].distance_miles == 0
    assert checkpoints[-1].distance_miles == pytest.approx(routes[0].distance_miles)
    assert checkpoints[-1].eta > checkpoints[0].eta
