"""Geographic helpers: distance along a polyline and interpolation."""

from __future__ import annotations

import math
from typing import Sequence

from .models import Coordinate

EARTH_RADIUS_MILES = 3958.7613
METERS_PER_MILE = 1609.344


def haversine_miles(a: Coordinate, b: Coordinate) -> float:
    """Great-circle distance between two points, in miles.

    Accurate to well under 1% for the short segments that make up a route.
    """
    lat1, lat2 = math.radians(a.lat), math.radians(b.lat)
    d_lat = lat2 - lat1
    d_lon = math.radians(b.lon - a.lon)
    h = math.sin(d_lat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(d_lon / 2) ** 2
    # min() guards against h drifting a hair above 1.0 from float rounding.
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(h)))


def cumulative_miles(points: Sequence[Coordinate]) -> list[float]:
    """Distance from the first point to each point; result[0] is always 0."""
    cumulative = [0.0]
    for previous, current in zip(points, points[1:]):
        cumulative.append(cumulative[-1] + haversine_miles(previous, current))
    return cumulative


def interpolate(a: Coordinate, b: Coordinate, fraction: float) -> Coordinate:
    """Point `fraction` (0..1) of the way from a to b.

    Linear interpolation of lat/lon is accurate enough because route
    segments are short (typically well under a mile). It does not handle the
    antimeridian (longitude +/-180), which is irrelevant for US routes.
    """
    return Coordinate(
        lat=a.lat + (b.lat - a.lat) * fraction,
        lon=a.lon + (b.lon - a.lon) * fraction,
    )
