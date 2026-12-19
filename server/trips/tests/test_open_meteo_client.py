"""Mocked tests for the Open-Meteo client (no network).

Fixture shape copies a REAL response captured on 2026-12-19: a list for
several locations, a bare object for one, units "mp/h" / "inch", UTC times.
"""

from datetime import datetime, timedelta, timezone

import pytest
import requests

from trips.domain.models import Coordinate, WeatherSample
from trips.services.clients.open_meteo import CHUNK_SIZE, OpenMeteoClient
from trips.services.errors import BadUpstreamResponse, UpstreamRejected, UpstreamUnavailable
from trips.tests.fakes import FakeCache, FakeResponse, FakeSession

UTC = timezone.utc
NOW = datetime(2026, 12, 19, 12, 30, tzinfo=UTC)
START = datetime(2026, 12, 20, 8, 0, tzinfo=UTC)
END = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)

UNITS = {"time": "iso8601", "wind_speed_10m": "mp/h", "rain": "inch", "showers": "inch", "snowfall": "inch"}


def location(wind=(10.0, 12.0, 14.0), rain=(0.0, 0.1, 0.0), showers=(0.0, 0.05, 0.0), snow=(0.0, 0.0, 0.3), units=None):
    times = ["2026-12-20T08:00", "2026-12-20T09:00", "2026-12-20T10:00"][: len(wind)]
    return {
        "hourly_units": units or UNITS,
        "hourly": {
            "time": times,
            "wind_speed_10m": list(wind),
            "rain": list(rain),
            "showers": list(showers),
            "snowfall": list(snow),
        },
    }


def make_client(*responses, cache=None):
    session = FakeSession(*responses)
    client = OpenMeteoClient(
        base_url="https://example.test/forecast",
        session=session,
        timeout=7,
        cache=cache if cache is not None else FakeCache(),
        ttl_seconds=1800,
        clock=lambda: NOW,
    )
    return client, session


def echo_locations(url, params):
    """Respond with one valid location per requested latitude."""
    count = len(params["latitude"].split(","))
    return FakeResponse([location() for _ in range(count)])


def points(n):
    # Distinct after 2-decimal rounding.
    return [Coordinate(30 + i * 0.05, -100 + i * 0.05) for i in range(n)]


def test_parses_samples_and_sums_rain_with_showers():
    client, _ = make_client(FakeResponse([location(), location()]))
    result = client.fetch_hourly(points(2), START, END)
    assert len(result) == 2
    nine = datetime(2026, 12, 20, 9, tzinfo=UTC)
    assert result[0][nine] == WeatherSample(wind_mph=12.0, rain_in_per_hr=pytest.approx(0.15), snow_in_per_hr=0.0)
    assert result[0][datetime(2026, 12, 20, 10, tzinfo=UTC)].snow_in_per_hr == 0.3


def test_single_location_bare_object_is_accepted():
    client, _ = make_client(FakeResponse(location()))
    result = client.fetch_hourly(points(1), START, END)
    assert len(result) == 1 and len(result[0]) == 3


def test_request_uses_spec_units_and_rounded_coordinates():
    client, session = make_client(FakeResponse([location()]))
    client.fetch_hourly([Coordinate(32.7767, -96.797)], START, END)
    call = session.calls[0]
    p = call["params"]
    assert p["wind_speed_unit"] == "mph" and p["precipitation_unit"] == "inch" and p["timezone"] == "GMT"
    assert p["latitude"] == "32.78" and p["longitude"] == "-96.80"
    assert p["start_hour"] == "2026-12-20T08:00" and p["end_hour"] == "2026-12-20T10:00"
    assert call["timeout"] == 7


def test_250_points_are_split_into_chunks_of_at_most_100_in_order():
    client, session = make_client(echo_locations, echo_locations, echo_locations)
    result = client.fetch_hourly(points(250), START, END)
    sizes = [len(c["params"]["latitude"].split(",")) for c in session.calls]
    assert sizes == [100, 100, 50]
    assert CHUNK_SIZE == 100
    assert len(result) == 250


def test_order_is_preserved_across_chunks():
    def tagged(url, params):
        lats = params["latitude"].split(",")
        # Encode each latitude into wind speed so we can see where it ended up.
        return FakeResponse([location(wind=(float(lat),) * 3) for lat in lats])

    client, _ = make_client(tagged, tagged)
    pts = points(150)
    result = client.fetch_hourly(pts, START, END)
    nine = datetime(2026, 12, 20, 9, tzinfo=UTC)
    for point, series in zip(pts, result):
        assert series[nine].wind_mph == pytest.approx(round(point.lat, 2))


def test_duplicate_points_are_requested_once_but_returned_for_each():
    client, session = make_client(FakeResponse([location()]))
    result = client.fetch_hourly([Coordinate(32.781, -96.8), Coordinate(32.784, -96.8)], START, END)
    assert session.calls[0]["params"]["latitude"] == "32.78"
    assert len(result) == 2 and result[0] == result[1]


def test_null_values_leave_the_hour_out():
    client, _ = make_client(FakeResponse([location(wind=(10.0, None, 14.0))]))
    series = client.fetch_hourly(points(1), START, END)[0]
    assert datetime(2026, 12, 20, 9, tzinfo=UTC) not in series
    assert len(series) == 2


def test_wrong_wind_unit_is_refused():
    bad = dict(UNITS, wind_speed_10m="km/h")
    client, _ = make_client(FakeResponse([location(units=bad)]))
    with pytest.raises(BadUpstreamResponse):
        client.fetch_hourly(points(1), START, END)


def test_wrong_precipitation_unit_is_refused():
    bad = dict(UNITS, snowfall="cm")
    client, _ = make_client(FakeResponse([location(units=bad)]))
    with pytest.raises(BadUpstreamResponse):
        client.fetch_hourly(points(1), START, END)


def test_wrong_number_of_locations_is_refused():
    client, _ = make_client(FakeResponse([location()]))
    with pytest.raises(BadUpstreamResponse):
        client.fetch_hourly(points(2), START, END)


def test_mismatched_array_lengths_are_refused():
    broken = location()
    broken["hourly"]["rain"] = [0.0]
    client, _ = make_client(FakeResponse([broken]))
    with pytest.raises(BadUpstreamResponse):
        client.fetch_hourly(points(1), START, END)


def test_http_400_with_reason_becomes_upstream_rejected():
    client, _ = make_client(FakeResponse({"error": True, "reason": "start_hour is out of range"}, status_code=400))
    with pytest.raises(UpstreamRejected, match="out of range"):
        client.fetch_hourly(points(1), START, END)


def test_error_flag_in_a_200_body_becomes_upstream_rejected():
    client, _ = make_client(FakeResponse({"error": True, "reason": "nope"}))
    with pytest.raises(UpstreamRejected):
        client.fetch_hourly(points(1), START, END)


@pytest.mark.parametrize("status", [429, 500, 503])
def test_rate_limit_and_server_errors_are_unavailable(status):
    client, _ = make_client(FakeResponse({}, status_code=status))
    with pytest.raises(UpstreamUnavailable):
        client.fetch_hourly(points(1), START, END)


def test_timeout_becomes_unavailable():
    client, _ = make_client(requests.Timeout("slow"))
    with pytest.raises(UpstreamUnavailable):
        client.fetch_hourly(points(1), START, END)


def test_second_identical_call_is_served_from_cache():
    client, session = make_client(FakeResponse([location()]))
    first = client.fetch_hourly(points(1), START, END)
    second = client.fetch_hourly(points(1), START, END)  # FakeSession would raise on a 2nd request
    assert len(session.calls) == 1
    assert first == second


def test_cache_entries_use_the_configured_ttl():
    cache = FakeCache()
    client, _ = make_client(FakeResponse([location()]), cache=cache)
    client.fetch_hourly(points(1), START, END)
    assert cache.ttls == [1800]


def test_only_uncached_points_are_requested():
    client, session = make_client(echo_locations, echo_locations)
    client.fetch_hourly(points(2), START, END)
    client.fetch_hourly(points(3), START, END)  # first two are cached
    assert len(session.calls[1]["params"]["latitude"].split(",")) == 1


def test_different_window_is_not_a_cache_hit():
    client, session = make_client(echo_locations, echo_locations)
    client.fetch_hourly(points(1), START, END)
    client.fetch_hourly(points(1), START, END + timedelta(hours=5))
    assert len(session.calls) == 2


def test_window_end_beyond_forecast_horizon_is_clamped():
    client, session = make_client(echo_locations)
    client.fetch_hourly(points(1), START, NOW + timedelta(days=40))
    assert session.calls[0]["params"]["end_hour"] == "2027-01-02T12:00"  # now + 14 days, on the hour


def test_window_entirely_beyond_horizon_gives_unknown_without_a_request():
    client, session = make_client()
    result = client.fetch_hourly(points(2), NOW + timedelta(days=30), NOW + timedelta(days=31))
    assert result == [{}, {}]
    assert session.calls == []


def test_end_is_rounded_up_to_cover_the_last_eta_hour():
    client, session = make_client(echo_locations)
    client.fetch_hourly(points(1), START, datetime(2026, 12, 20, 9, 40, tzinfo=UTC))
    assert session.calls[0]["params"]["end_hour"] == "2026-12-20T10:00"


def test_empty_points_make_no_request():
    client, session = make_client()
    assert client.fetch_hourly([], START, END) == []
    assert session.calls == []


def test_naive_datetimes_rejected():
    client, _ = make_client()
    with pytest.raises(ValueError):
        client.fetch_hourly(points(1), datetime(2026, 12, 20, 8), END)
    with pytest.raises(ValueError):
        client.fetch_hourly(points(1), START, END.replace(tzinfo=None))


def test_end_before_start_rejected():
    client, _ = make_client()
    with pytest.raises(ValueError):
        client.fetch_hourly(points(1), END, START)
