"""Mocked tests for the Mapbox client (no network, no real token).

The Mapbox fixtures below are SYNTHETIC: hand-written from the documented
schema, not captured responses. The real smoke test (integration/) checks the
assumptions against the live API.
"""

import pytest
import requests

from trips.domain.geo import METERS_PER_MILE
from trips.domain.models import Coordinate
from trips.services.clients.mapbox import MapboxClient, pounds_to_metric_tons
from trips.services.errors import (
    BadUpstreamResponse,
    ConfigurationError,
    NoRouteFound,
    UpstreamRejected,
    UpstreamUnavailable,
)
from trips.tests.fakes import FakeResponse, FakeSession

TOKEN = "pk.FAKE-TOKEN-should-never-leak-123"
DALLAS = Coordinate(32.78, -96.80)
DENVER = Coordinate(39.74, -104.99)


def route(coords=((-96.8, 32.78), (-97.0, 33.0), (-97.2, 33.2)), durations=(100.0, 200.0), distance=16093.44):
    leg = {"annotation": {"duration": list(durations), "distance": [1.0] * len(durations)}}
    return {
        "distance": distance,
        "duration": sum(durations),
        "geometry": {"type": "LineString", "coordinates": [list(c) for c in coords]},
        "legs": [leg],
    }


def directions(*routes, code="Ok"):
    return {"code": code, "routes": list(routes)}


def make(*responses, token=TOKEN):
    session = FakeSession(*responses)
    return MapboxClient(token=token, session=session, timeout=9), session


# ---- routes ---------------------------------------------------------------


def test_route_is_converted_to_lat_lon_miles_and_seconds():
    client, _ = make(FakeResponse(directions(route())))
    (parsed,) = client.get_routes(DALLAS, DENVER, 20000)
    assert parsed.coordinates[0] == Coordinate(lat=32.78, lon=-96.8)  # lon/lat swapped
    assert parsed.coordinates[-1] == Coordinate(lat=33.2, lon=-97.2)
    assert parsed.distance_miles == pytest.approx(16093.44 / METERS_PER_MILE)  # 10 miles
    assert parsed.duration_s == 300.0
    assert parsed.segment_durations_s == [100.0, 200.0]


def test_up_to_three_routes_are_returned_in_provider_order():
    client, _ = make(FakeResponse(directions(route(distance=1000), route(distance=2000), route(distance=3000))))
    routes = client.get_routes(DALLAS, DENVER, 20000)
    assert [round(r.distance_miles * METERS_PER_MILE) for r in routes] == [1000, 2000, 3000]


def test_more_than_three_routes_are_truncated():
    client, _ = make(FakeResponse(directions(*[route() for _ in range(5)])))
    assert len(client.get_routes(DALLAS, DENVER, 0)) == 3


def test_segment_durations_dropped_when_count_does_not_match_geometry():
    client, _ = make(FakeResponse(directions(route(durations=(100.0,)))))  # 3 coords need 2 durations
    assert client.get_routes(DALLAS, DENVER, 0)[0].segment_durations_s is None


def test_segment_durations_missing_annotation_gives_none():
    raw = route()
    del raw["legs"][0]["annotation"]
    client, _ = make(FakeResponse(directions(raw)))
    assert client.get_routes(DALLAS, DENVER, 0)[0].segment_durations_s is None


def test_segment_durations_from_several_legs_are_concatenated():
    raw = route(coords=((0, 0), (1, 1), (2, 2), (3, 3)), durations=(1.0, 2.0, 3.0))
    raw["legs"] = [{"annotation": {"duration": [1.0, 2.0]}}, {"annotation": {"duration": [3.0]}}]
    client, _ = make(FakeResponse(directions(raw)))
    assert client.get_routes(DALLAS, DENVER, 0)[0].segment_durations_s == [1.0, 2.0, 3.0]


def test_request_parameters():
    client, session = make(FakeResponse(directions(route())))
    client.get_routes(DALLAS, DENVER, 44092.452437)  # = 20 metric tons
    call = session.calls[0]
    assert call["url"].endswith("/mapbox/driving/-96.800000,32.780000;-104.990000,39.740000")
    p = call["params"]
    assert p["alternatives"] == "true" and p["geometries"] == "geojson" and p["overview"] == "full"
    assert p["annotations"] == "distance,duration"
    assert p["max_weight"] == 20.0
    assert p["access_token"] == TOKEN
    assert call["timeout"] == 9


def test_zero_load_omits_max_weight():
    client, session = make(FakeResponse(directions(route())))
    client.get_routes(DALLAS, DENVER, 0)
    assert "max_weight" not in session.calls[0]["params"]


def test_pounds_to_metric_tons_converts_and_clamps():
    assert pounds_to_metric_tons(2204.62262185) == 1.0
    assert pounds_to_metric_tons(80_000) == pytest.approx(36.29, abs=0.01)
    assert pounds_to_metric_tons(10_000_000) == 100.0  # clamped to Mapbox's maximum


@pytest.mark.parametrize("bad", [-1, float("nan")])
def test_invalid_load_rejected(bad):
    with pytest.raises(ValueError):
        pounds_to_metric_tons(bad)


def test_code_no_route_raises_no_route_found():
    client, _ = make(FakeResponse({"code": "NoRoute", "routes": []}))
    with pytest.raises(NoRouteFound):
        client.get_routes(DALLAS, DENVER, 0)


def test_empty_routes_with_ok_code_raises_no_route_found():
    client, _ = make(FakeResponse(directions()))
    with pytest.raises(NoRouteFound):
        client.get_routes(DALLAS, DENVER, 0)


def test_other_failure_code_raises_rejected():
    client, _ = make(FakeResponse({"code": "InvalidInput", "message": "bad"}))
    with pytest.raises(UpstreamRejected):
        client.get_routes(DALLAS, DENVER, 0)


@pytest.mark.parametrize("status", [401, 403, 422])
def test_client_error_statuses_raise_rejected(status):
    client, _ = make(FakeResponse({"message": "Not Authorized - Invalid Token"}, status_code=status))
    with pytest.raises(UpstreamRejected):
        client.get_routes(DALLAS, DENVER, 0)


@pytest.mark.parametrize("status", [429, 500, 502, 503])
def test_rate_limit_and_server_errors_raise_unavailable(status):
    client, _ = make(FakeResponse({}, status_code=status))
    with pytest.raises(UpstreamUnavailable):
        client.get_routes(DALLAS, DENVER, 0)


@pytest.mark.parametrize("failure", [requests.Timeout("slow"), requests.ConnectionError("down")])
def test_network_failures_raise_unavailable(failure):
    client, _ = make(failure)
    with pytest.raises(UpstreamUnavailable):
        client.get_routes(DALLAS, DENVER, 0)


def test_invalid_json_raises_bad_response():
    client, _ = make(FakeResponse(invalid_json=True))
    with pytest.raises(BadUpstreamResponse):
        client.get_routes(DALLAS, DENVER, 0)


@pytest.mark.parametrize(
    "broken",
    [
        {"distance": 1, "duration": 1},  # no geometry
        route(coords=((0, 0),)),  # one point
        route(distance=0),  # zero distance
        route(distance=float("nan")),
    ],
)
def test_malformed_route_raises_bad_response(broken):
    client, _ = make(FakeResponse(directions(broken)))
    with pytest.raises(BadUpstreamResponse):
        client.get_routes(DALLAS, DENVER, 0)


def test_missing_token_raises_configuration_error_without_calling_out():
    client, session = make(token="")
    with pytest.raises(ConfigurationError):
        client.get_routes(DALLAS, DENVER, 0)
    with pytest.raises(ConfigurationError):
        client.geocode("Dallas")
    assert session.calls == []


# ---- token never leaks -----------------------------------------------------


def _assert_clean(exc_info):
    text = str(exc_info.value) + repr(exc_info.value) + repr(exc_info.value.__cause__) + repr(exc_info.value.__context__)
    assert TOKEN not in text
    assert "access_token" not in text


@pytest.mark.parametrize(
    "response",
    [
        requests.Timeout(f"Read timed out. https://api.mapbox.com/x?access_token={TOKEN}"),
        requests.ConnectionError(f"failed https://api.mapbox.com/x?access_token={TOKEN}"),
        FakeResponse({"message": f"Invalid token {TOKEN}"}, status_code=401),
        FakeResponse({}, status_code=503),
    ],
)
def test_token_never_appears_in_errors(response):
    client, _ = make(response)
    with pytest.raises((UpstreamUnavailable, UpstreamRejected)) as exc_info:
        client.get_routes(DALLAS, DENVER, 0)
    _assert_clean(exc_info)


# ---- geocoding ---------------------------------------------------------------


def feature(lon=-96.797, lat=32.7767, name="Dallas", full="Dallas, Texas, United States", formatted="Texas, United States"):
    props = {"name": name, "place_formatted": formatted}
    if full:
        props["full_address"] = full
    return {"geometry": {"type": "Point", "coordinates": [lon, lat]}, "properties": props}


def test_geocode_converts_feature_to_place():
    client, session = make(FakeResponse({"features": [feature()]}))
    (place,) = client.geocode("  Dallas ", limit=3)
    assert place.name == "Dallas"
    assert place.label == "Dallas, Texas, United States"
    assert place.coordinate == Coordinate(lat=32.7767, lon=-96.797)
    p = session.calls[0]["params"]
    assert p["q"] == "Dallas" and p["limit"] == 3 and p["access_token"] == TOKEN


def test_geocode_label_falls_back_to_name_and_region():
    client, _ = make(FakeResponse({"features": [feature(full=None)]}))
    assert client.geocode("Dallas")[0].label == "Dallas, Texas, United States"


def test_geocode_no_results_gives_empty_list():
    client, _ = make(FakeResponse({"features": []}))
    assert client.geocode("zzzzzz") == []


def test_geocode_skips_malformed_features():
    client, _ = make(FakeResponse({"features": [{"geometry": None}, feature()]}))
    assert len(client.geocode("Dallas")) == 1


def test_geocode_unexpected_shape_raises_bad_response():
    client, _ = make(FakeResponse({"nope": 1}))
    with pytest.raises(BadUpstreamResponse):
        client.geocode("Dallas")


@pytest.mark.parametrize("blank", ["", "   ", None])
def test_geocode_blank_query_rejected_without_calling_out(blank):
    client, session = make()
    with pytest.raises(ValueError):
        client.geocode(blank)
    assert session.calls == []
