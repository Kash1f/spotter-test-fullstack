"""HTTP-level tests for POST /api/analyze/ (fake provider clients, no network)."""

import json
import re

import pytest
from rest_framework.test import APIClient

from trips.domain.models import Coordinate, Route, WeatherSample
from trips.services import factory
from trips.services.errors import (
    BadUpstreamResponse,
    ConfigurationError,
    NoRouteFound,
    UpstreamRejected,
    UpstreamUnavailable,
)
from trips.tests.fakes import FakeMapbox, FakeWeather
from trips.tests.test_trip_analyzer import make_route
from trips.throttles import AnalyzeThrottle

URL = "/api/analyze/"
TOKEN = "pk.SECRET-should-never-be-in-a-response"


def payload(**overrides):
    body = {
        "origin": {"lat": 30.0, "lon": -100.0, "label": "A"},
        "destination": {"lat": 31.5, "lon": -100.0, "label": "B"},
        "departure_time": "2026-12-21T08:00:00Z",
        "load_lb": 20000,
        "interval_miles": 25,
    }
    body.update(overrides)
    return body


@pytest.fixture
def install(monkeypatch):
    """Replace the real provider clients with fakes."""

    def _install(mapbox=None, weather=None):
        mapbox = mapbox or FakeMapbox([make_route(100, 2), make_route(100, 3, lon=-98)])
        weather = weather or FakeWeather(lambda c, h: WeatherSample(5, 0, 0))
        monkeypatch.setattr(factory, "get_mapbox_client", lambda: mapbox)
        monkeypatch.setattr(factory, "get_weather_client", lambda: weather)
        return mapbox, weather

    return _install


def post(body):
    return APIClient().post(URL, body, format="json")


# ---- success ----------------------------------------------------------------


def test_success_response_shape(install):
    install()
    response = post(payload())
    assert response.status_code == 200
    data = response.json()

    assert set(data) == {
        "recommended_index", "recommended_has_no_travel", "reason", "routing_profile", "warnings", "routes",
        "heatmap_start", "heatmap_hours",
    }
    assert data["heatmap_start"] == "2026-12-21T08:00:00Z" and data["heatmap_hours"] == 49
    assert len(data["routes"]) == 2
    route = data["routes"][0]
    assert set(route) == {
        "index", "rank", "recommended", "distance_miles", "duration_s", "metrics", "geometry", "checkpoints",
    }
    assert set(route["metrics"]) == {
        "no_travel_miles", "severe_miles", "high_miles", "avg_risk", "unknown_miles", "weather_coverage",
    }
    cp = route["checkpoints"][1]
    assert set(cp) == {"index", "lat", "lon", "distance_miles", "eta", "risk_by_hour", "weather", "risk"}
    assert len(cp["risk_by_hour"]) == data["heatmap_hours"] and set(cp["risk_by_hour"]) <= set("01234-")
    assert cp["eta"] == "2026-12-21T08:30:00Z"
    assert cp["risk"]["level"] == "LOW" and cp["risk"]["load_escalated"] is False
    assert cp["weather"] == {"wind_mph": 5.0, "rain_in_per_hr": 0.0, "snow_in_per_hr": 0.0}


def test_etas_are_whole_seconds_even_when_the_maths_gives_fractions(install):
    install(mapbox=FakeMapbox([make_route(100, 2.0001)]))  # 7200.36 s: checkpoint times are not whole seconds
    etas = [c["eta"] for c in post(payload()).json()["routes"][0]["checkpoints"]]
    assert all(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", eta) for eta in etas)


def test_geometry_is_geojson_order_lon_then_lat(install):
    install()
    first = post(payload()).json()["routes"][0]["geometry"][0]
    assert first == [-100.0, 30.0]


def test_inputs_reach_the_provider_correctly(install):
    mapbox, weather = install()
    post(payload(load_lb=44000, interval_miles=50))
    origin, destination, load = mapbox.route_calls[0]
    assert origin == Coordinate(30.0, -100.0) and destination == Coordinate(31.5, -100.0) and load == 44000
    assert len(weather.calls[0]["points"]) == 2 * 3  # 100 mi at 50 mi: 0, 50, 100 per route


def test_interval_defaults_to_25(install):
    _, weather = install()
    body = payload()
    del body["interval_miles"]
    assert post(body).status_code == 200
    assert len(weather.calls[0]["points"]) == 2 * 5


def test_departure_with_offset_is_converted_to_utc(install):
    install()
    data = post(payload(departure_time="2026-12-21T02:00:00-06:00")).json()
    assert data["routes"][0]["checkpoints"][0]["eta"] == "2026-12-21T08:00:00Z"


def test_unknown_weather_is_null_not_zero(install):
    install(weather=FakeWeather(lambda c, h: None))
    data = post(payload()).json()
    route = data["routes"][0]
    assert all(c["weather"] is None and c["risk"] is None for c in route["checkpoints"])
    assert route["metrics"]["avg_risk"] is None
    assert route["metrics"]["unknown_miles"] == 100.0
    assert route["metrics"]["weather_coverage"] == 0.0


# ---- validation -------------------------------------------------------------


@pytest.mark.parametrize(
    "overrides",
    [
        {"departure_time": "2026-12-21T08:00:00"},  # no timezone
        {"departure_time": "tomorrow"},
        {"departure_time": 12345},
        {"interval_miles": 30},
        {"load_lb": -1},
        {"load_lb": 10_000_000},
        {"load_lb": "nan"},
        {"origin": {"lat": 91, "lon": 0}},
        {"origin": {"lat": 30, "lon": 181}},
        {"destination": {"lat": 30.0, "lon": -100.0}},  # same place as origin
        {"origin": "Dallas"},
    ],
)
def test_invalid_input_is_a_400_and_never_calls_a_provider(install, overrides):
    mapbox, weather = install()
    response = post(payload(**overrides))
    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "invalid_request" and "details" in error
    assert mapbox.route_calls == [] and weather.calls == []


@pytest.mark.parametrize("missing", ["origin", "destination", "departure_time", "load_lb"])
def test_missing_required_field_is_a_400(install, missing):
    install()
    body = payload()
    del body[missing]
    response = post(body)
    assert response.status_code == 400
    assert missing in response.json()["error"]["details"]


def test_malformed_json_is_a_400_with_our_error_shape():
    response = APIClient().post(URL, "{not json", content_type="application/json")
    assert response.status_code == 400
    assert "code" in response.json()["error"]


def test_wrong_method_is_a_405_with_our_error_shape():
    response = APIClient().get(URL)
    assert response.status_code == 405
    assert "error" in response.json()


# ---- provider errors --------------------------------------------------------


@pytest.mark.parametrize(
    "error, status, code",
    [
        (NoRouteFound("mapbox", "none"), 422, "no_route"),
        (UpstreamUnavailable("mapbox", "down"), 503, "service_unavailable"),
        (UpstreamRejected("mapbox", "bad token"), 502, "upstream_rejected"),
        (BadUpstreamResponse("mapbox", "garbage"), 502, "bad_upstream_response"),
        (ConfigurationError("mapbox", "MAPBOX_ACCESS_TOKEN is not set"), 500, "server_misconfigured"),
    ],
)
def test_routing_errors_map_to_http_status(install, error, status, code):
    install(mapbox=FakeMapbox(error=error))
    response = post(payload())
    assert response.status_code == status
    assert response.json()["error"]["code"] == code


def test_weather_outage_fails_the_whole_request_with_503(install):
    install(weather=FakeWeather(error=UpstreamUnavailable("open-meteo", "down")))
    response = post(payload())
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"


def test_error_bodies_expose_no_internal_detail(install):
    secret_message = f"request to https://api.mapbox.com/x?access_token={TOKEN} failed"
    install(mapbox=FakeMapbox(error=UpstreamRejected("mapbox", secret_message)))
    text = json.dumps(post(payload()).json())
    assert TOKEN not in text and "access_token" not in text and "api.mapbox.com" not in text


def test_configuration_error_does_not_reveal_which_setting_is_missing(install):
    install(mapbox=FakeMapbox(error=ConfigurationError("mapbox", "MAPBOX_ACCESS_TOKEN is not set")))
    text = json.dumps(post(payload()).json())
    assert "MAPBOX" not in text and "TOKEN" not in text


# ---- throttling -------------------------------------------------------------


def test_analyze_is_rate_limited(install, monkeypatch):
    install()
    monkeypatch.setattr(AnalyzeThrottle, "THROTTLE_RATES", {"analyze": "2/min"})
    assert post(payload()).status_code == 200
    assert post(payload()).status_code == 200
    third = post(payload())
    assert third.status_code == 429
    assert third.json()["error"]["code"] == "rate_limited"
