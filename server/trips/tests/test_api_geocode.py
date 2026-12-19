import pytest
from rest_framework.test import APIClient

from trips.domain.models import Coordinate, Place
from trips.services import factory
from trips.services.errors import UpstreamUnavailable
from trips.tests.fakes import FakeMapbox
from trips.throttles import GeocodeThrottle

URL = "/api/geocode/"
DALLAS = Place("Dallas", "Dallas, Texas, United States", Coordinate(32.78, -96.8))


@pytest.fixture
def mapbox(monkeypatch):
    fake = FakeMapbox(places=[DALLAS])
    monkeypatch.setattr(factory, "get_mapbox_client", lambda: fake)
    return fake


def test_returns_places_with_lat_lon(mapbox):
    response = APIClient().get(URL, {"q": "Dallas"})
    assert response.status_code == 200
    assert response.json() == {
        "places": [{"name": "Dallas", "label": "Dallas, Texas, United States", "lat": 32.78, "lon": -96.8}]
    }
    assert mapbox.geocode_calls == [("Dallas", 5)]


def test_empty_result_is_an_empty_list(monkeypatch):
    monkeypatch.setattr(factory, "get_mapbox_client", lambda: FakeMapbox(places=[]))
    assert APIClient().get(URL, {"q": "zzzz"}).json() == {"places": []}


@pytest.mark.parametrize("params", [{}, {"q": ""}, {"q": "a"}, {"q": "x" * 101}])
def test_bad_query_is_a_400_and_costs_no_provider_call(mapbox, params):
    response = APIClient().get(URL, params)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"
    assert mapbox.geocode_calls == []


def test_provider_outage_is_a_503(monkeypatch):
    monkeypatch.setattr(factory, "get_mapbox_client", lambda: FakeMapbox(error=UpstreamUnavailable("mapbox", "down")))
    response = APIClient().get(URL, {"q": "Dallas"})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"


def test_geocode_is_rate_limited(mapbox, monkeypatch):
    monkeypatch.setattr(GeocodeThrottle, "THROTTLE_RATES", {"geocode": "1/min"})
    assert APIClient().get(URL, {"q": "Dallas"}).status_code == 200
    assert APIClient().get(URL, {"q": "Dallas"}).status_code == 429
