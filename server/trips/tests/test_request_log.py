"""Request logging for /api/analyze/ and the staff-only logs page."""

import json
import logging

import pytest
from django.db import DatabaseError
from rest_framework.test import APIClient

from config.databases import build_databases
from trips import log_views, request_log
from trips.domain.models import WeatherSample
from trips.models import AnalyzeLog
from trips.services import factory
from trips.services.errors import NoRouteFound
from trips.tests.fakes import FakeMapbox, FakeWeather
from trips.tests.test_api_analyze import payload
from trips.tests.test_trip_analyzer import make_route

pytestmark = pytest.mark.django_db

SECRET_PLACE = "Secret Street 42, Hidden Town"
SECRET_IP = "203.0.113.77"
SECRET_TOKEN = "pk.SECRET-should-never-be-stored"


@pytest.fixture
def install(monkeypatch):
    def _install(mapbox=None):
        mapbox = mapbox or FakeMapbox([make_route(100, 2), make_route(100, 3, lon=-98)])
        monkeypatch.setattr(factory, "get_mapbox_client", lambda: mapbox)
        monkeypatch.setattr(factory, "get_weather_client", lambda: FakeWeather(lambda c, h: WeatherSample(5, 0, 0)))

    return _install


def analyze(body=None, **extra):
    return APIClient().post("/api/analyze/", body or payload(), format="json", **extra)


# ---- what is recorded ----------------------------------------------------------


def test_a_successful_call_writes_one_row_with_counts(install):
    install()
    assert analyze(payload(load_lb=33000, interval_miles=50)).status_code == 200
    row = AnalyzeLog.objects.get()
    assert row.status_code == 200 and row.error_code == ""
    assert row.route_count == 2
    assert row.checkpoint_count and row.checkpoint_count > 0
    assert row.interval_miles == 50 and row.load_lb == 33000
    assert row.weather_coverage == 1.0
    assert row.duration_ms >= 0


def test_a_rejected_call_is_logged_with_its_error_code(install):
    install()
    assert analyze(payload(load_lb=-5)).status_code == 400
    row = AnalyzeLog.objects.get()
    assert row.status_code == 400 and row.error_code == "invalid_request"
    assert row.route_count is None


def test_a_provider_error_is_logged(install):
    install(FakeMapbox(error=NoRouteFound("mapbox", "none")))
    assert analyze().status_code == 422
    assert AnalyzeLog.objects.get().error_code == "no_route"


def test_other_endpoints_are_not_logged(install):
    install()
    APIClient().get("/api/health/")
    assert AnalyzeLog.objects.count() == 0


def test_garbage_body_does_not_break_logging(install):
    install()
    response = APIClient().post("/api/analyze/", data="not json", content_type="application/json")
    assert response.status_code == 400
    assert AnalyzeLog.objects.get().load_lb is None


def test_one_console_line_of_json(install, caplog):
    install()
    with caplog.at_level(logging.INFO, logger="trips.requestlog"):
        analyze()
    lines = [r.getMessage() for r in caplog.records if r.name == "trips.requestlog"]
    assert len(lines) == 1
    entry = json.loads(lines[0])
    assert entry["event"] == "analyze" and entry["route_count"] == 2 and "duration_ms" in entry


# ---- privacy ------------------------------------------------------------------


def test_no_address_place_or_token_reaches_the_database_or_the_log(install, caplog, settings):
    settings.MAPBOX_ACCESS_TOKEN = SECRET_TOKEN
    install()
    body = payload()
    body["origin"]["label"] = SECRET_PLACE
    body["destination"]["label"] = SECRET_PLACE
    with caplog.at_level(logging.DEBUG):
        analyze(body, REMOTE_ADDR=SECRET_IP, HTTP_X_FORWARDED_FOR=SECRET_IP)

    stored = json.dumps(list(AnalyzeLog.objects.values()), default=str)
    logged = " ".join(r.getMessage() for r in caplog.records)
    for secret in (SECRET_PLACE, SECRET_IP, SECRET_TOKEN, "30.0", "-100.0", "31.5"):
        assert secret not in stored, f"{secret} reached the database"
        assert secret not in logged, f"{secret} reached the log"


def test_model_has_no_column_for_addresses_or_places():
    names = {f.name for f in AnalyzeLog._meta.get_fields()}
    assert names.isdisjoint({"ip", "ip_address", "client_ip", "origin", "destination", "lat", "lon", "token", "label"})


# ---- logging never breaks the API ----------------------------------------------


def test_a_database_failure_does_not_change_the_response(install, monkeypatch, caplog):
    install()

    def broken(**_):
        raise DatabaseError("db is down")

    monkeypatch.setattr(AnalyzeLog.objects, "create", broken)
    with caplog.at_level(logging.WARNING, logger="trips.requestlog"):
        response = analyze()
    assert response.status_code == 200
    assert any("request log failed: DatabaseError" in r.getMessage() for r in caplog.records)


# ---- the logs page: staff only -------------------------------------------------


@pytest.fixture
def staff(django_user_model, client):
    user = django_user_model.objects.create_user("guard", password="pw-for-tests-only", is_staff=True)
    client.force_login(user)
    return client


def make_rows(n):
    for i in range(n):
        AnalyzeLog.objects.create(duration_ms=100 + i, status_code=200, route_count=2, checkpoint_count=30, interval_miles=25, load_lb=40000, weather_coverage=0.5)


def test_page_redirects_anonymous_visitors_to_the_admin_login(client):
    response = client.get("/logs/")
    assert response.status_code == 302 and response["Location"].startswith("/admin/login/")


def test_page_rejects_a_logged_in_user_who_is_not_staff(django_user_model, client):
    client.force_login(django_user_model.objects.create_user("plain", password="pw-for-tests-only"))
    assert client.get("/logs/").status_code == 302


def test_page_renders_for_staff(staff):
    response = staff.get("/logs/")
    assert response.status_code == 200
    assert b"DataTable" in response.content and b"Weather coverage" in response.content


def test_data_endpoint_is_forbidden_without_staff_login(client):
    assert client.get("/logs/data/").status_code == 403


def test_data_endpoint_pages_on_the_server(staff):
    make_rows(60)
    first = staff.get("/logs/data/", {"draw": 3, "start": 0, "length": 25}).json()
    assert first["draw"] == 3 and first["recordsTotal"] == 60 and len(first["data"]) == 25
    last = staff.get("/logs/data/", {"start": 50, "length": 25}).json()
    assert len(last["data"]) == 10


def test_data_endpoint_orders_by_the_requested_column(staff):
    make_rows(5)
    ascending = staff.get("/logs/data/", {"order[0][column]": 1, "order[0][dir]": "asc", "length": 5}).json()
    descending = staff.get("/logs/data/", {"order[0][column]": 1, "order[0][dir]": "desc", "length": 5}).json()
    assert [r[1] for r in ascending["data"]] == [100, 101, 102, 103, 104]
    assert [r[1] for r in descending["data"]] == [104, 103, 102, 101, 100]


def test_data_endpoint_limits_page_size_and_ignores_bad_input(staff):
    make_rows(150)
    assert len(staff.get("/logs/data/", {"length": -1}).json()["data"]) == 1  # -1 ("all") is not allowed
    assert len(staff.get("/logs/data/", {"length": 100000}).json()["data"]) == log_views.MAX_PAGE_SIZE
    assert staff.get("/logs/data/", {"start": "x", "length": "y", "order[0][column]": 99}).status_code == 200


def test_cells_are_formatted(staff):
    make_rows(1)
    row = staff.get("/logs/data/").json()["data"][0]
    assert row[2] == 200 and row[3] == "-" and row[7] == "40,000" and row[8] == "50%"


# ---- database selection ---------------------------------------------------------


def test_sqlite_when_no_url(tmp_path):
    assert build_databases("", tmp_path)["default"]["ENGINE"].endswith("sqlite3")


def test_postgres_url_is_parsed(tmp_path):
    db = build_databases("postgres://guard:p%40ss@db.internal:6543/logs", tmp_path)["default"]
    assert (db["USER"], db["PASSWORD"], db["HOST"], db["PORT"], db["NAME"]) == ("guard", "p@ss", "db.internal", "6543", "logs")
    assert db["ENGINE"].endswith("postgresql")


def test_other_schemes_are_refused(tmp_path):
    with pytest.raises(ValueError):
        build_databases("mysql://x@y/z", tmp_path)


def test_request_log_module_exposes_the_middleware():
    assert request_log.AnalyzeLogMiddleware
