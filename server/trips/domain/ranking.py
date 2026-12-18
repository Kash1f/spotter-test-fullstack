"""Route recommendation: strict lexicographic ranking, lowest key wins.

Priority (spec order, with No Travel added as the top criterion because a
route containing impassable stretches must never beat one without):

    1. fewest No Travel miles
    2. fewest Severe miles
    3. fewest High miles
    4. lowest average risk
    5. shortest travel time

Why quantize? Miles are floats, so two routes almost never tie exactly and
criteria 4-5 would never matter. Grouping miles into MILES_TOLERANCE-sized
buckets (and average risk into AVG_RISK_STEP buckets) makes "practically
equal" an exact tie. Bucketing (rather than pairwise "within tolerance"
checks) keeps the order transitive, so sorting is well-defined. The
trade-off: two values straddling a bucket edge (0.49 vs 0.51 miles) can land
in different buckets.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

from .models import RouteMetrics

MILES_TOLERANCE = 1.0
AVG_RISK_STEP = 0.05


@dataclass(frozen=True)
class RankingResult:
    order: list[int]  # indices into the input, best first
    recommended_index: int
    recommended_has_no_travel: bool  # True => even the best route has impassable miles


def _bucket(value: float, size: float) -> int:
    """Nearest bucket index, halves rounding up (unlike round(), which rounds halves to even)."""
    return math.floor(value / size + 0.5)


def ranking_key(metrics: RouteMetrics) -> tuple:
    # Unknown average (no weather at all) sorts after any known average.
    avg = math.inf if metrics.avg_risk is None else _bucket(metrics.avg_risk, AVG_RISK_STEP)
    return (
        _bucket(metrics.no_travel_miles, MILES_TOLERANCE),
        _bucket(metrics.severe_miles, MILES_TOLERANCE),
        _bucket(metrics.high_miles, MILES_TOLERANCE),
        avg,
        metrics.duration_s,
    )


def rank_routes(routes: Sequence[RouteMetrics]) -> RankingResult:
    if not routes:
        raise ValueError("at least one route is required")
    # sorted() is stable: exact ties keep the routing provider's order.
    order = sorted(range(len(routes)), key=lambda i: ranking_key(routes[i]))
    best = order[0]
    return RankingResult(
        order=order,
        recommended_index=best,
        recommended_has_no_travel=routes[best].no_travel_miles >= MILES_TOLERANCE / 2,
    )
