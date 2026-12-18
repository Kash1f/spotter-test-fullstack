"""Route-level aggregation: turn per-checkpoint levels into mile-based metrics.

Each checkpoint "owns" the stretch of road halfway to each neighbour:

    checkpoints at   0    25    50    75    100
    miles owned     12.5   25    25    25   12.5

so a short final interval or an uneven spacing is weighted fairly.
"""

from __future__ import annotations

from typing import Optional, Sequence

from .models import RiskLevel, RouteMetrics


def owned_miles(distances_miles: Sequence[float]) -> list[float]:
    """Miles of road each checkpoint is responsible for (sums to total distance)."""
    n = len(distances_miles)
    if n == 0:
        raise ValueError("at least one checkpoint is required")
    if n == 1:
        return [0.0]
    owned = []
    for i, here in enumerate(distances_miles):
        before = (here - distances_miles[i - 1]) / 2 if i > 0 else 0.0
        after = (distances_miles[i + 1] - here) / 2 if i < n - 1 else 0.0
        owned.append(before + after)
    return owned


def compute_route_metrics(
    distances_miles: Sequence[float],
    levels: Sequence[Optional[RiskLevel]],
    duration_s: float,
) -> RouteMetrics:
    """Aggregate parallel lists of checkpoint distances and risk levels.

    A level of None means the forecast was unavailable for that checkpoint.
    Those miles are reported as `unknown_miles` and excluded from the
    average; they are never silently treated as Low.
    """
    if len(distances_miles) != len(levels):
        raise ValueError("distances_miles and levels must have the same length")

    miles = owned_miles(distances_miles)
    by_level = {level: 0.0 for level in RiskLevel}
    unknown = 0.0
    for owned, level in zip(miles, levels):
        if level is None:
            unknown += owned
        else:
            by_level[level] += owned

    known = sum(by_level.values())
    avg_risk = sum(int(level) * m for level, m in by_level.items()) / known if known > 0 else None

    return RouteMetrics(
        distance_miles=distances_miles[-1],
        duration_s=duration_s,
        no_travel_miles=by_level[RiskLevel.NO_TRAVEL],
        severe_miles=by_level[RiskLevel.SEVERE],
        high_miles=by_level[RiskLevel.HIGH],
        avg_risk=avg_risk,
        unknown_miles=unknown,
    )
