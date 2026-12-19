import math

import pytest

from trips.domain.models import Coordinate
from trips.domain.simplify import MILES_PER_DEGREE_LAT, simplify_polyline


def line(n, lat0=30.0, lon0=-100.0, step=0.01):
    """n points along a straight north-going line."""
    return [Coordinate(lat0 + i * step, lon0) for i in range(n)]


def test_straight_line_collapses_to_its_endpoints():
    pts = line(50)
    assert simplify_polyline(pts, 0.05) == [pts[0], pts[-1]]


def test_a_corner_is_kept():
    # North 10 miles, then east 10 miles: the corner is far from the chord.
    north = [Coordinate(30 + i * (10 / MILES_PER_DEGREE_LAT) / 10, -100) for i in range(11)]
    corner = north[-1]
    east_step = (10 / (MILES_PER_DEGREE_LAT * math.cos(math.radians(corner.lat)))) / 10
    east = [Coordinate(corner.lat, -100 + i * east_step) for i in range(1, 11)]
    pts = north + east
    result = simplify_polyline(pts, 0.1)
    assert corner in result
    assert result[0] == pts[0] and result[-1] == pts[-1]
    assert len(result) < len(pts)


def test_first_and_last_points_always_kept_and_order_preserved():
    pts = [Coordinate(30 + i * 0.01, -100 + (0.02 if i % 2 else 0)) for i in range(40)]
    result = simplify_polyline(pts, 0.2)
    assert result[0] == pts[0] and result[-1] == pts[-1]
    positions = [pts.index(p) for p in result]
    assert positions == sorted(positions)


def test_every_dropped_point_is_within_tolerance_of_the_result_line():
    # A wiggly line; check the guarantee itself, not just the count.
    pts = [Coordinate(30 + i * 0.002, -100 + 0.003 * math.sin(i / 3)) for i in range(400)]
    tolerance = 0.05
    result = simplify_polyline(pts, tolerance)
    assert 2 < len(result) < len(pts)

    from trips.domain.simplify import _distance_to_segment_miles

    indices = [pts.index(p) for p in result]
    for (i, j) in zip(indices, indices[1:]):
        for k in range(i + 1, j):
            assert _distance_to_segment_miles(pts[k], pts[i], pts[j]) <= tolerance + 1e-9


def test_zero_or_negative_tolerance_returns_everything():
    pts = line(10)
    assert simplify_polyline(pts, 0) == pts
    assert simplify_polyline(pts, -1) == pts


@pytest.mark.parametrize("n", [0, 1, 2])
def test_tiny_inputs_returned_unchanged(n):
    pts = line(n)
    assert simplify_polyline(pts, 1.0) == pts


def test_duplicate_points_do_not_crash():
    pts = [Coordinate(30, -100)] * 5 + [Coordinate(31, -100)]
    result = simplify_polyline(pts, 0.1)
    assert result[0] == pts[0] and result[-1] == pts[-1]


def test_ten_thousand_points_do_not_hit_the_recursion_limit():
    pts = [Coordinate(30 + i * 0.0005, -100 + 0.01 * math.sin(i / 50)) for i in range(10_000)]
    result = simplify_polyline(pts, 0.06)
    assert 2 < len(result) < 2_000


def test_input_is_not_modified():
    pts = line(20)
    copy = list(pts)
    simplify_polyline(pts, 0.5)
    assert pts == copy
