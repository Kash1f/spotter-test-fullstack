import pytest

from trips.domain.geo import cumulative_miles, haversine_miles, interpolate
from trips.domain.models import Coordinate


def test_same_point_is_zero():
    p = Coordinate(40.0, -100.0)
    assert haversine_miles(p, p) == 0.0


def test_one_degree_of_longitude_at_equator():
    # 2*pi*R/360 with R = 3958.7613 mi
    assert haversine_miles(Coordinate(0, 0), Coordinate(0, 1)) == pytest.approx(69.093, abs=0.01)


def test_new_york_to_los_angeles_is_about_2445_miles():
    nyc, la = Coordinate(40.7128, -74.0060), Coordinate(34.0522, -118.2437)
    assert haversine_miles(nyc, la) == pytest.approx(2445, rel=0.01)


def test_distance_is_symmetric():
    a, b = Coordinate(30, -97), Coordinate(35, -90)
    assert haversine_miles(a, b) == pytest.approx(haversine_miles(b, a))


def test_cumulative_miles_starts_at_zero_and_increases():
    pts = [Coordinate(0, 0), Coordinate(0, 0.5), Coordinate(0, 1)]
    cum = cumulative_miles(pts)
    assert cum[0] == 0.0
    assert cum == sorted(cum)
    assert cum[-1] == pytest.approx(69.093, abs=0.01)


def test_cumulative_miles_single_point():
    assert cumulative_miles([Coordinate(1, 1)]) == [0.0]


def test_interpolate_midpoint_and_ends():
    a, b = Coordinate(10, 20), Coordinate(20, 40)
    assert interpolate(a, b, 0) == a
    assert interpolate(a, b, 1) == b
    assert interpolate(a, b, 0.5) == Coordinate(15, 30)
