"""The API docs page and OpenAPI file (/api/docs/, /api/schema/)."""

import yaml
from django.core.management import call_command
from rest_framework.test import APIClient

from trips.domain.models import WeatherSample
from trips.services import factory
from trips.tests.fakes import FakeMapbox, FakeWeather
from trips.tests.test_api_analyze import payload
from trips.tests.test_trip_analyzer import make_route


def schema():
    response = APIClient().get("/api/schema/")
    assert response.status_code == 200
    return yaml.safe_load(response.content)


def test_docs_page_is_served():
    response = APIClient().get("/api/docs/")
    assert response.status_code == 200
    assert b"swagger" in response.content.lower()


def test_schema_lists_the_three_endpoints():
    paths = schema()["paths"]
    assert set(paths) == {"/api/health/", "/api/geocode/", "/api/analyze/"}
    assert "post" in paths["/api/analyze/"] and "get" in paths["/api/geocode/"]


def test_schema_has_no_warnings_or_errors(tmp_path):
    # --fail-on-warn turns any generation warning (for example an unresolvable type) into a failure.
    call_command("spectacular", "--validate", "--fail-on-warn", file=str(tmp_path / "schema.yml"))


def test_analyze_request_documents_validated_fields():
    body = schema()["components"]["schemas"]["AnalyzeRequest"]
    assert set(body["properties"]) == {"origin", "destination", "departure_time", "load_lb", "interval_miles"}
    assert set(body["required"]) == {"origin", "destination", "departure_time", "load_lb"}


def test_documented_response_fields_match_a_real_response(monkeypatch):
    """If result_to_dict gains or loses a field, the docs must change with it."""
    monkeypatch.setattr(factory, "get_mapbox_client", lambda: FakeMapbox([make_route(100, 2), make_route(100, 3, lon=-98)]))
    monkeypatch.setattr(factory, "get_weather_client", lambda: FakeWeather(lambda c, h: WeatherSample(5, 0, 0)))
    real = APIClient().post("/api/analyze/", payload(), format="json").json()
    components = schema()["components"]["schemas"]

    assert set(components["AnalyzeResponse"]["properties"]) == set(real)
    route = real["routes"][0]
    assert set(components["Route"]["properties"]) == set(route)
    assert set(components["RouteMetrics"]["properties"]) == set(route["metrics"])
    assert set(components["Checkpoint"]["properties"]) == set(route["checkpoints"][0])
