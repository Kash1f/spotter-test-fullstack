"""Checkpoint generation: where is the truck, and when, every N miles?

Algorithm
---------
1. Compute cumulative haversine distance at every polyline vertex.
2. Scale those distances so the last one equals the router's reported total
   (polyline distance and reported distance differ slightly).
3. Compute cumulative travel time at every vertex (from per-segment
   durations if available, otherwise proportional to distance).
4. For each target distance (0, N, 2N, ... and the destination), find the
   segment containing it and linearly interpolate BOTH position and time
   with the same fraction.
"""

from __future__ import annotations

from bisect import bisect_right
from datetime import datetime, timedelta, timezone

from .geo import cumulative_miles, interpolate
from .models import Checkpoint, Route

_EPSILON = 1e-9


def generate_checkpoints(route: Route, departure: datetime, interval_miles: float) -> list[Checkpoint]:
    """Return checkpoints at 0, N, 2N, ... miles plus the destination.

    Raises ValueError for invalid input (bad interval, naive datetime,
    degenerate route, or inconsistent segment durations).
    """
    if interval_miles <= 0:
        raise ValueError("interval_miles must be positive")
    if departure.tzinfo is None or departure.utcoffset() is None:
        raise ValueError("departure must be timezone-aware")
    if len(route.coordinates) < 2:
        raise ValueError("route needs at least two coordinates")
    if route.distance_miles <= 0:
        raise ValueError("route distance must be positive")

    polyline_miles = cumulative_miles(route.coordinates)
    if polyline_miles[-1] <= 0:
        raise ValueError("route has zero length")

    scale = route.distance_miles / polyline_miles[-1]
    vertex_miles = [d * scale for d in polyline_miles]
    vertex_seconds = _vertex_seconds(route, vertex_miles)
    departure_utc = departure.astimezone(timezone.utc)

    checkpoints: list[Checkpoint] = []
    for index, target in enumerate(_target_distances(vertex_miles[-1], interval_miles)):
        # Segment j satisfies vertex_miles[j] <= target < vertex_miles[j + 1].
        # The destination (target == total) clamps to the last segment, fraction 1.
        j = min(bisect_right(vertex_miles, target) - 1, len(vertex_miles) - 2)
        segment_miles = vertex_miles[j + 1] - vertex_miles[j]
        fraction = (target - vertex_miles[j]) / segment_miles if segment_miles > 0 else 0.0
        fraction = min(max(fraction, 0.0), 1.0)

        elapsed = vertex_seconds[j] + (vertex_seconds[j + 1] - vertex_seconds[j]) * fraction
        checkpoints.append(
            Checkpoint(
                index=index,
                coordinate=interpolate(route.coordinates[j], route.coordinates[j + 1], fraction),
                distance_miles=target,
                elapsed_s=elapsed,
                eta=departure_utc + timedelta(seconds=elapsed),
            )
        )
    return checkpoints


def _target_distances(total_miles: float, interval_miles: float) -> list[float]:
    """0, N, 2N, ... strictly before the end, then the destination itself.

    Stopping just short of the end avoids a duplicate when the total is an
    exact multiple of the interval (100 mi at 25 mi -> 0,25,50,75,100).
    """
    targets: list[float] = []
    k = 0
    while k * interval_miles < total_miles - _EPSILON:
        targets.append(k * interval_miles)
        k += 1
    targets.append(total_miles)
    return targets


def _vertex_seconds(route: Route, vertex_miles: list[float]) -> list[float]:
    """Cumulative travel time at each polyline vertex."""
    if route.segment_durations_s is not None:
        if len(route.segment_durations_s) != len(route.coordinates) - 1:
            raise ValueError("segment_durations_s must have one entry per polyline segment")
        if any(d < 0 for d in route.segment_durations_s):
            raise ValueError("segment durations must be non-negative")
        seconds = [0.0]
        for duration in route.segment_durations_s:
            seconds.append(seconds[-1] + duration)
        return seconds

    if route.duration_s < 0:
        raise ValueError("route duration must be non-negative")
    total = vertex_miles[-1]
    return [route.duration_s * d / total for d in vertex_miles]
