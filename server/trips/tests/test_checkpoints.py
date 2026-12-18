import math
from datetime import datetime, timedelta, timezone

import pytest

from trips.domain.checkpoints import generate_checkpoints
from trips.domain.geo import haversine_miles
from trips.domain.models import Coordinate, Route

DEPARTURE = datetime(2026, 12, 20, 8, 0, tzinfo=timezone.utc)
ONE_DEGREE = 69.093  # miles of longitude at the equator


def equator_route(*lons, duration_s=3600.0, distance_miles=None, segments=None):
    coords = [Coordinate(0.0, lon) for lon in lons]
    miles = distance_miles if distance_miles is not None else abs(lons[-1] - lons[0]) * ONE_DEGREE
    return Route(coords, distance_miles=miles, duration_s=duration_s, segment_durations_s=segments)


def test_spacing_origin_destination_and_count():
    # ~69.09 miles at 25-mile spacing: 0, 25, 50, destination
    cps = generate_checkpoints(equator_route(0, 0.5, 1.0), DEPARTURE, 25)
    assert [round(c.distance_miles, 1) for c in cps] == [0.0, 25.0, 50.0, 69.1]
    assert [c.index for c in cps] == [0, 1, 2, 3]
    assert cps[0].coordinate == Coordinate(0.0, 0.0)
    assert cps[-1].coordinate.lon == pytest.approx(1.0)


def test_checkpoint_position_is_interpolated_along_the_road():
    cps = generate_checkpoints(equator_route(0, 0.5, 1.0), DEPARTURE, 25)
    # 25 miles in = 25/69.093 degrees of longitude
    assert cps[1].coordinate.lon == pytest.approx(25 / ONE_DEGREE, abs=1e-3)
    # and the haversine distance back to the origin matches the target
    assert haversine_miles(cps[0].coordinate, cps[1].coordinate) == pytest.approx(25, abs=0.05)


def test_exact_multiple_has_no_duplicate_destination():
    route = equator_route(0, 1, distance_miles=100.0)
    cps = generate_checkpoints(route, DEPARTURE, 25)
    assert [c.distance_miles for c in cps] == pytest.approx([0, 25, 50, 75, 100])


def test_interval_longer_than_route_gives_origin_and_destination_only():
    cps = generate_checkpoints(equator_route(0, 1), DEPARTURE, 150)
    assert len(cps) == 2
    assert cps[0].distance_miles == 0
    assert cps[1].distance_miles == pytest.approx(ONE_DEGREE, abs=0.01)


def test_eta_proportional_to_distance_without_segment_durations():
    route = equator_route(0, 1, distance_miles=100.0, duration_s=7200)  # 2 h
    cps = generate_checkpoints(route, DEPARTURE, 25)
    assert [c.elapsed_s for c in cps] == pytest.approx([0, 1800, 3600, 5400, 7200])
    assert cps[2].eta == DEPARTURE + timedelta(hours=1)


def test_eta_uses_segment_durations_when_speeds_differ():
    # Two ~34.5 mi segments: the first takes 1 h, the second 3 h.
    route = equator_route(0, 0.5, 1.0, segments=[3600, 10800])
    cps = generate_checkpoints(route, DEPARTURE, 25)
    # 25 mi is ~72% through segment 1 -> ~0.72 h. Proportional-to-distance would
    # have given 25/69.1 * 4 h = 1.45 h, so this proves segment durations matter.
    assert cps[1].elapsed_s == pytest.approx(3600 * 25 / (ONE_DEGREE / 2), rel=0.01)
    # 50 mi is in the slow segment: 1 h + ~0.45 of 3 h
    expected = 3600 + 10800 * (50 - ONE_DEGREE / 2) / (ONE_DEGREE / 2)
    assert cps[2].elapsed_s == pytest.approx(expected, rel=0.01)
    assert cps[-1].elapsed_s == pytest.approx(14400)


def test_reported_distance_rescales_checkpoint_distances():
    # Polyline is ~69.09 mi but the router says 76 mi: checkpoints follow 76.
    route = equator_route(0, 1, distance_miles=76.0)
    cps = generate_checkpoints(route, DEPARTURE, 25)
    assert [round(c.distance_miles, 1) for c in cps] == [0.0, 25.0, 50.0, 75.0, 76.0]


def test_eta_is_returned_in_utc_regardless_of_departure_zone():
    cst = timezone(timedelta(hours=-6))
    departure = datetime(2026, 12, 20, 2, 0, tzinfo=cst)  # == 08:00 UTC
    cps = generate_checkpoints(equator_route(0, 1, distance_miles=50, duration_s=3600), departure, 25)
    assert cps[0].eta == DEPARTURE
    assert cps[0].eta.utcoffset() == timedelta(0)
    assert cps[-1].eta == DEPARTURE + timedelta(hours=1)


def test_duplicate_vertices_do_not_break_interpolation():
    base = equator_route(0, 0.5, 0.5, 1.0)  # zero-length middle segment
    route = Route(base.coordinates, base.distance_miles, base.duration_s)
    cps = generate_checkpoints(route, DEPARTURE, 25)
    assert [round(c.distance_miles, 1) for c in cps] == [0.0, 25.0, 50.0, 69.1]
    assert all(not math.isnan(c.coordinate.lat) and not math.isnan(c.coordinate.lon) for c in cps)


def test_trailing_duplicate_vertex_is_handled():
    coords = [Coordinate(0, 0), Coordinate(0, 1), Coordinate(0, 1)]
    cps = generate_checkpoints(Route(coords, 69.093, 3600), DEPARTURE, 25)
    assert cps[-1].coordinate.lon == pytest.approx(1.0)
    assert cps[-1].elapsed_s == pytest.approx(3600)


def test_checkpoint_distances_and_times_never_decrease():
    route = equator_route(0, 0.3, 0.9, 1.0, 2.0, distance_miles=150, segments=[100, 900, 50, 2000])
    cps = generate_checkpoints(route, DEPARTURE, 10)
    assert [c.distance_miles for c in cps] == sorted(c.distance_miles for c in cps)
    assert [c.elapsed_s for c in cps] == sorted(c.elapsed_s for c in cps)
    assert cps[0].elapsed_s == 0 and cps[-1].distance_miles == pytest.approx(150)


@pytest.mark.parametrize("interval", [0, -5])
def test_non_positive_interval_rejected(interval):
    with pytest.raises(ValueError, match="interval"):
        generate_checkpoints(equator_route(0, 1), DEPARTURE, interval)


def test_naive_departure_rejected():
    with pytest.raises(ValueError, match="timezone-aware"):
        generate_checkpoints(equator_route(0, 1), datetime(2026, 12, 20, 8, 0), 25)


def test_degenerate_routes_rejected():
    with pytest.raises(ValueError, match="two coordinates"):
        generate_checkpoints(Route([Coordinate(0, 0)], 10, 10), DEPARTURE, 25)
    with pytest.raises(ValueError, match="zero length"):
        generate_checkpoints(Route([Coordinate(0, 0), Coordinate(0, 0)], 10, 10), DEPARTURE, 25)
    with pytest.raises(ValueError, match="distance must be positive"):
        generate_checkpoints(Route([Coordinate(0, 0), Coordinate(0, 1)], 0, 10), DEPARTURE, 25)


def test_wrong_number_of_segment_durations_rejected():
    with pytest.raises(ValueError, match="one entry per polyline segment"):
        generate_checkpoints(equator_route(0, 0.5, 1.0, segments=[3600]), DEPARTURE, 25)


def test_negative_segment_duration_rejected():
    with pytest.raises(ValueError, match="non-negative"):
        generate_checkpoints(equator_route(0, 0.5, 1.0, segments=[3600, -1]), DEPARTURE, 25)
