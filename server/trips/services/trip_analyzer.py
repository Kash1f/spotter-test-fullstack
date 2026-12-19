"""The orchestrator: the only place that joins the outside world to the domain logic.

    routes (Mapbox) -> checkpoints + ETAs -> ONE weather call -> per-checkpoint
    risk -> per-route metrics -> ranking

The clients are passed in (not created here), so tests use fakes and no
network. Anything the forecast could not cover stays `None` (unknown) all the
way to `unknown_miles`; it is never turned into Low.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Optional

from ..domain.checkpoints import generate_checkpoints
from ..domain.heatmap import HEATMAP_HOURS, risk_by_hour
from ..domain.metrics import compute_route_metrics
from ..domain.models import Checkpoint, CheckpointRisk, Coordinate, Route, RouteMetrics, WeatherSample
from ..domain.ranking import rank_routes
from ..domain.risk import classify_checkpoint
from ..domain.simplify import simplify_polyline
from ..domain.weather_lookup import nearest_hour_utc, pick_sample

DEFAULT_SIMPLIFY_TOLERANCE_MILES = 0.06  # about 100 m: invisible on a map, far fewer points
EXPECTED_ROUTES = 3


@dataclass(frozen=True)
class TripRequest:
    origin: Coordinate
    destination: Coordinate
    departure: datetime  # timezone-aware
    load_lb: float
    interval_miles: float


@dataclass(frozen=True)
class CheckpointResult:
    checkpoint: Checkpoint
    weather: Optional[WeatherSample]  # None = no forecast for that hour
    risk: Optional[CheckpointRisk]  # None whenever weather is None
    risk_by_hour: str  # heatmap data: one character per forecast hour (see domain/heatmap.py)


@dataclass(frozen=True)
class RouteResult:
    index: int  # position in the provider's order
    route: Route
    geometry: list[Coordinate]  # simplified, for display only
    checkpoints: list[CheckpointResult]
    metrics: RouteMetrics
    weather_coverage: float  # share of the route's miles that have a forecast, 0..1
    rank: int  # 1 = best
    recommended: bool


@dataclass(frozen=True)
class AnalysisResult:
    routes: list[RouteResult]  # provider order
    recommended_index: int
    recommended_has_no_travel: bool
    reason: str  # why the recommended route won (from the ranking)
    warnings: list[str]
    heatmap_start: datetime  # UTC whole hour that heatmap hour 0 refers to


def analyze(
    request: TripRequest,
    mapbox: Any,
    weather: Any,
    simplify_tolerance_miles: float = DEFAULT_SIMPLIFY_TOLERANCE_MILES,
) -> AnalysisResult:
    """Run the whole pipeline. Provider failures propagate as our own error types."""
    routes = mapbox.get_routes(request.origin, request.destination, request.load_lb)

    checkpoint_lists = [generate_checkpoints(r, request.departure, request.interval_miles) for r in routes]
    heatmap_start = nearest_hour_utc(request.departure)  # hour 0 = the hour the first checkpoint's forecast uses
    series_lists = _series_for(checkpoint_lists, weather, heatmap_start)
    samples = [
        [pick_sample(series, cp.eta) for series, cp in zip(route_series, checkpoints)]
        for route_series, checkpoints in zip(series_lists, checkpoint_lists)
    ]

    checkpoint_results: list[list[CheckpointResult]] = []
    metrics: list[RouteMetrics] = []
    for i, (checkpoints, route_samples) in enumerate(zip(checkpoint_lists, samples)):
        results = [
            CheckpointResult(
                checkpoint=cp,
                weather=sample,
                risk=classify_checkpoint(sample, request.load_lb) if sample is not None else None,
                risk_by_hour=risk_by_hour(series, heatmap_start, request.load_lb),
            )
            for cp, sample, series in zip(checkpoints, route_samples, series_lists[i])
        ]
        checkpoint_results.append(results)
        metrics.append(
            compute_route_metrics(
                [cp.distance_miles for cp in checkpoints],
                [r.risk.level if r.risk is not None else None for r in results],
                routes[i].duration_s,
            )
        )

    ranking = rank_routes(metrics)
    rank_of = {route_index: position for position, route_index in enumerate(ranking.order, start=1)}

    route_results = [
        RouteResult(
            index=i,
            route=route,
            geometry=simplify_polyline(route.coordinates, simplify_tolerance_miles),
            checkpoints=checkpoint_results[i],
            metrics=metrics[i],
            weather_coverage=_coverage(metrics[i]),
            rank=rank_of[i],
            recommended=i == ranking.recommended_index,
        )
        for i, route in enumerate(routes)
    ]
    return AnalysisResult(
        routes=route_results,
        recommended_index=ranking.recommended_index,
        recommended_has_no_travel=ranking.recommended_has_no_travel,
        reason=ranking.reason,
        warnings=_warnings(route_results, ranking.recommended_has_no_travel),
        heatmap_start=heatmap_start,
    )


def _series_for(checkpoint_lists: list[list[Checkpoint]], weather: Any, heatmap_start: datetime) -> list[list[Any]]:
    """One weather request for every checkpoint of every route; hourly series per checkpoint.

    The window covers the whole trip (every ETA) AND the heatmap's hours
    (hour 0 to hour 48 from departure), so the same data serves both the
    ETA-based markers and the slider, with no extra requests.
    """
    flat = [cp for checkpoints in checkpoint_lists for cp in checkpoints]
    start = min(min(cp.eta for cp in flat), heatmap_start)
    end = max(max(cp.eta for cp in flat), heatmap_start + timedelta(hours=HEATMAP_HOURS - 1))
    series = weather.fetch_hourly([cp.coordinate for cp in flat], start, end)
    if len(series) != len(flat):
        raise ValueError("weather client returned the wrong number of series")

    result: list[list[Any]] = []
    cursor = 0
    for checkpoints in checkpoint_lists:
        result.append(series[cursor : cursor + len(checkpoints)])
        cursor += len(checkpoints)
    return result


def _coverage(metrics: RouteMetrics) -> float:
    if metrics.distance_miles <= 0:
        return 0.0
    return max(0.0, min(1.0, 1.0 - metrics.unknown_miles / metrics.distance_miles))


def _warnings(routes: list[RouteResult], recommended_has_no_travel: bool) -> list[str]:
    warnings: list[str] = []
    if len(routes) < EXPECTED_ROUTES:
        warnings.append(f"Only {len(routes)} route{'s' if len(routes) != 1 else ''} available for this trip.")
    if all(r.weather_coverage == 0 for r in routes):
        warnings.append(
            "No forecast is available for this departure time, so the routes could not be compared on weather. "
            "The recommendation is based on travel time only."
        )
    elif any(r.weather_coverage < 1 for r in routes):
        warnings.append(
            "The forecast does not cover the whole trip. Routes are compared only on the miles that have forecast data."
        )
    if recommended_has_no_travel:
        warnings.append("Every route has stretches where travel is not advised. The recommended route has the least.")
    return warnings
