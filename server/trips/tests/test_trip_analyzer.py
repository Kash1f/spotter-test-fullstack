"""Orchestrator tests with fake clients (no network)."""

from datetime import datetime, timedelta, timezone

import pytest

from trips.domain.models import Coordinate, Route, RiskLevel, WeatherSample
from trips.services.errors import NoRouteFound, UpstreamUnavailable
from trips.services.trip_analyzer import TripRequest, analyze
from trips.tests.fakes import FakeMapbox, FakeWeather

UTC = timezone.utc
DEPART = datetime(2026, 12, 21, 8, 0, tzinfo=UTC)
MILES_PER_DEG = 69.0934  # miles per degree of latitude on our sphere


def make_route(miles=100.0, hours=2.0, lon=-100.0, points=21):
    """A straight north-going route of exactly `miles` taking `hours`."""
    end_lat = 30.0 + miles / MILES_PER_DEG
    coords = [Coordinate(30.0 + (end_lat - 30.0) * i / (points - 1), lon) for i in range(points)]
    return Route(coordinates=coords, distance_miles=miles, duration_s=hours * 3600)


def trip(load_lb=20_000, interval=25):
    return TripRequest(
        origin=Coordinate(30.0, -100.0),
        destination=Coordinate(31.5, -100.0),
        departure=DEPART,
        load_lb=load_lb,
        interval_miles=interval,
    )


def calm(coordinate, hour):
    return WeatherSample(wind_mph=5, rain_in_per_hr=0, snow_in_per_hr=0)


def run(routes, sample_for=calm, load_lb=20_000, interval=25, **weather_kwargs):
    mapbox = FakeMapbox(routes)
    weather = FakeWeather(sample_for, **weather_kwargs)
    result = analyze(trip(load_lb, interval), mapbox, weather)
    return result, mapbox, weather


def test_calm_single_route_has_no_risk_and_full_coverage():
    result, _, _ = run([make_route()])
    (r,) = result.routes
    assert [c.checkpoint.distance_miles for c in r.checkpoints] == [0, 25, 50, 75, 100]
    assert all(c.risk.level == RiskLevel.LOW for c in r.checkpoints)
    assert r.metrics.severe_miles == 0 and r.metrics.no_travel_miles == 0
    assert r.metrics.avg_risk == 0
    assert r.weather_coverage == 1.0
    assert r.rank == 1 and r.recommended and result.recommended_index == 0


def test_provider_receives_origin_destination_and_load():
    _, mapbox, _ = run([make_route()], load_lb=44_000)
    origin, destination, load = mapbox.route_calls[0]
    assert origin == Coordinate(30.0, -100.0) and destination == Coordinate(31.5, -100.0) and load == 44_000


def test_one_weather_request_covers_every_checkpoint_of_every_route():
    routes = [make_route(100, 2), make_route(100, 3, lon=-98)]
    _, _, weather = run(routes)
    assert len(weather.calls) == 1
    call = weather.calls[0]
    assert len(call["points"]) == 10  # 5 checkpoints x 2 routes
    assert call["start"] == DEPART
    # the window also covers the heatmap's 49 hours (hour 0 to 48), which is longer than this 3 h trip
    assert call["end"] == DEPART + timedelta(hours=48)


def test_eta_hour_decides_the_weather_each_checkpoint_gets():
    # ETAs are 8:00, 8:30, 9:00, 9:30, 10:00 -> forecast hours 8, 9, 9, 10, 10 (:30 rounds up).
    def storm_at_10(coordinate, hour):
        wind = 50 if hour.hour == 10 else 5
        return WeatherSample(wind, 0, 0)

    result, _, _ = run([make_route(100, 2)], storm_at_10)
    levels = [c.risk.level for c in result.routes[0].checkpoints]
    assert levels == [RiskLevel.LOW, RiskLevel.LOW, RiskLevel.LOW, RiskLevel.SEVERE, RiskLevel.SEVERE]
    assert result.routes[0].metrics.severe_miles == pytest.approx(37.5)


def test_route_through_a_storm_loses_to_a_slower_calm_route():
    def storm_on_lon_100(coordinate, hour):
        return WeatherSample(50 if abs(coordinate.lon + 100) < 0.5 else 5, 0, 0)

    fast_stormy = make_route(100, 2, lon=-100)
    slow_calm = make_route(100, 3, lon=-98)
    result, _, _ = run([fast_stormy, slow_calm], storm_on_lon_100)

    stormy, calm_route = result.routes  # provider order is kept
    assert stormy.metrics.severe_miles == pytest.approx(100)
    assert calm_route.metrics.severe_miles == 0
    assert result.recommended_index == 1
    assert (stormy.rank, calm_route.rank) == (2, 1)
    assert (stormy.recommended, calm_route.recommended) == (False, True)


def test_heavy_load_raises_wind_and_is_flagged():
    wind_40 = lambda coordinate, hour: WeatherSample(40, 0, 0)  # noqa: E731

    heavy, _, _ = run([make_route()], wind_40, load_lb=45_000)
    assert {c.risk.level for c in heavy.routes[0].checkpoints} == {RiskLevel.SEVERE}
    assert all(c.risk.load_escalated for c in heavy.routes[0].checkpoints)

    light, _, _ = run([make_route()], wind_40, load_lb=35_000)
    assert {c.risk.level for c in light.routes[0].checkpoints} == {RiskLevel.HIGH}
    assert not any(c.risk.load_escalated for c in light.routes[0].checkpoints)


def test_missing_forecast_stays_unknown_and_never_becomes_low():
    result, _, _ = run([make_route(100, 2), make_route(100, 3, lon=-98)], sample_for=lambda c, h: None)
    for r in result.routes:
        assert all(c.weather is None and c.risk is None for c in r.checkpoints)
        assert r.metrics.unknown_miles == pytest.approx(100)
        assert r.metrics.avg_risk is None
        assert r.weather_coverage == 0
    assert any("No forecast" in w for w in result.warnings)
    assert result.recommended_index == 0  # no weather: the shorter trip wins


def test_forecast_ending_early_makes_only_the_late_checkpoints_unknown():
    def only_until_9(coordinate, hour):
        return calm(coordinate, hour) if hour.hour <= 9 else None

    result, _, _ = run([make_route(100, 2)], only_until_9)
    r = result.routes[0]
    assert [c.risk is None for c in r.checkpoints] == [False, False, False, True, True]
    assert r.metrics.unknown_miles == pytest.approx(37.5)
    assert r.weather_coverage == pytest.approx(0.625)
    assert any("does not cover the whole trip" in w for w in result.warnings)


@pytest.mark.parametrize("count, warns", [(1, True), (2, True), (3, False)])
def test_warns_when_fewer_than_three_routes(count, warns):
    routes = [make_route(100, 2 + i, lon=-100 + i) for i in range(count)]
    result, _, _ = run(routes)
    assert any("available for this trip" in w for w in result.warnings) is warns


def test_route_with_no_travel_is_flagged_even_when_it_is_the_best():
    no_travel = lambda coordinate, hour: WeatherSample(60, 0, 0)  # noqa: E731
    result, _, _ = run([make_route(100, 2), make_route(100, 3, lon=-98)], no_travel)
    assert result.recommended_has_no_travel
    assert any("not advised" in w for w in result.warnings)


def test_geometry_is_simplified_but_checkpoints_use_the_full_line():
    route = make_route(100, 2, points=500)
    result, _, _ = run([route])
    r = result.routes[0]
    assert len(r.geometry) == 2  # a straight line collapses to its endpoints
    assert r.geometry[0] == route.coordinates[0] and r.geometry[-1] == route.coordinates[-1]
    assert len(r.checkpoints) == 5


def test_duration_comes_from_the_provider():
    result, _, _ = run([make_route(100, 2.5)])
    assert result.routes[0].metrics.duration_s == 9000


def test_provider_errors_propagate_unchanged():
    with pytest.raises(NoRouteFound):
        analyze(trip(), FakeMapbox(error=NoRouteFound("mapbox", "none")), FakeWeather())
    with pytest.raises(UpstreamUnavailable):
        analyze(trip(), FakeMapbox([make_route()]), FakeWeather(error=UpstreamUnavailable("open-meteo", "down")))


def test_wrong_number_of_weather_series_is_an_error_not_a_silent_shift():
    with pytest.raises(ValueError):
        run([make_route()], wrong_length=True)


# ---- heatmap data (risk for each forecast hour, from departure) ----------------------------

def test_every_checkpoint_gets_a_49_hour_risk_string_and_the_result_says_where_hour_zero_is():
    result, _, _ = run([make_route()])
    assert result.heatmap_start == DEPART
    for c in result.routes[0].checkpoints:
        assert len(c.risk_by_hour) == 49
        assert set(c.risk_by_hour) == {"0"}  # calm all the time


def test_hour_zero_starts_at_the_departure_hour_rounded_like_the_markers_do():
    # 08:40 rounds to the 09:00 forecast hour (:30 rounds up), so hour 0 is 09:00
    late = TripRequest(Coordinate(30.0, -100.0), Coordinate(31.5, -100.0), DEPART.replace(minute=40), 20_000, 25)
    result = analyze(late, FakeMapbox([make_route()]), FakeWeather(calm))
    assert result.heatmap_start == DEPART.replace(hour=9)


def test_a_storm_in_one_hour_shows_in_that_hour_only():
    def storm_at_hour_5(coordinate, hour):
        wind = 50 if hour == DEPART + timedelta(hours=5) else 5
        return WeatherSample(wind_mph=wind, rain_in_per_hr=0, snow_in_per_hr=0)

    result, _, _ = run([make_route()], sample_for=storm_at_hour_5, load_lb=10_000)
    pattern = result.routes[0].checkpoints[0].risk_by_hour
    assert pattern[5] == str(int(RiskLevel.SEVERE))  # 50 mph, light load: Severe
    assert pattern.replace(pattern[5], "", 1) == "0" * 48


def test_the_load_rules_apply_to_the_hourly_risk_too():
    def wind_41(coordinate, hour):
        return WeatherSample(wind_mph=41, rain_in_per_hr=0, snow_in_per_hr=0)

    light, _, _ = run([make_route()], sample_for=wind_41, load_lb=20_000)
    heavy, _, _ = run([make_route()], sample_for=wind_41, load_lb=45_000)
    assert set(light.routes[0].checkpoints[0].risk_by_hour) == {str(int(RiskLevel.HIGH))}
    assert set(heavy.routes[0].checkpoints[0].risk_by_hour) == {str(int(RiskLevel.SEVERE))}  # over 40,000 lb


def test_hour_zero_matches_the_departure_checkpoints_own_level():
    def varied(coordinate, hour):
        return WeatherSample(wind_mph=5 + 4 * (hour.hour % 6), rain_in_per_hr=0, snow_in_per_hr=0)

    result, _, _ = run([make_route()], sample_for=varied)
    first = result.routes[0].checkpoints[0]
    assert first.risk_by_hour[0] == str(int(first.risk.level))


def test_hours_without_a_forecast_are_unknown_never_low():
    def only_first_ten_hours(coordinate, hour):
        if hour >= DEPART + timedelta(hours=10):
            return None
        return WeatherSample(wind_mph=5, rain_in_per_hr=0, snow_in_per_hr=0)

    result, _, _ = run([make_route()], sample_for=only_first_ten_hours)
    pattern = result.routes[0].checkpoints[0].risk_by_hour
    assert pattern[:10] == "0" * 10
    assert set(pattern[10:]) == {"-"}


def test_no_forecast_at_all_gives_an_all_unknown_string():
    result, _, _ = run([make_route()], sample_for=lambda c, h: None)
    assert set(result.routes[0].checkpoints[0].risk_by_hour) == {"-"}
