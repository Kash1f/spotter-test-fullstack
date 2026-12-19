"""Polyline simplification (Douglas-Peucker) for the geometry sent to the browser.

A real route has about 10,000 points, far more than a map can show. We drop
points that lie within `tolerance_miles` of the straight line between their
kept neighbours. This is ONLY for display: checkpoints and ETAs are computed
from the full-precision line before simplifying.

Written with an explicit stack instead of recursion so a 10,000-point route
cannot hit Python's recursion limit.
"""

from __future__ import annotations

import math
from typing import Sequence

from .models import Coordinate

MILES_PER_DEGREE_LAT = 69.0933  # 2 * pi * Earth radius / 360


def simplify_polyline(points: Sequence[Coordinate], tolerance_miles: float) -> list[Coordinate]:
    """Return a subset of `points` (order kept) that stays within tolerance of the original line.

    The first and last points are always kept. A tolerance of 0 or less
    returns every point unchanged.
    """
    n = len(points)
    if tolerance_miles <= 0 or n <= 2:
        return list(points)

    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        first, last = stack.pop()
        farthest, index = 0.0, -1
        for i in range(first + 1, last):
            distance = _distance_to_segment_miles(points[i], points[first], points[last])
            if distance > farthest:
                farthest, index = distance, i
        if index != -1 and farthest > tolerance_miles:
            keep[index] = True
            stack.append((first, index))
            stack.append((index, last))
    return [p for p, kept in zip(points, keep) if kept]


def _distance_to_segment_miles(p: Coordinate, a: Coordinate, b: Coordinate) -> float:
    """Distance from p to segment a-b in miles, on a flat local projection.

    Accurate enough for the short spans inside one route (the projection error
    is far below any tolerance we use).
    """
    scale_x = MILES_PER_DEGREE_LAT * math.cos(math.radians((a.lat + b.lat) / 2))
    ax, ay = a.lon * scale_x, a.lat * MILES_PER_DEGREE_LAT
    bx, by = b.lon * scale_x, b.lat * MILES_PER_DEGREE_LAT
    px, py = p.lon * scale_x, p.lat * MILES_PER_DEGREE_LAT

    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    if length_sq == 0:  # a and b are the same point
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length_sq))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))
