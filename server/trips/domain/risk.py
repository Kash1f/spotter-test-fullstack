"""Weather risk classification: threshold bands, load rules, worst-hazard.

Boundary convention (the spec's bands overlap at their edges):
  - Bands are half-open [lower, upper): a value exactly on a boundary belongs
    to the HIGHER level (wind 25.0 -> Moderate, rain 0.25 -> High).
  - The spec says rain/snow No Travel is strictly ">" its limit, so exactly
    1.00 in/hr rain and exactly 3.0 in/hr snow are SEVERE, not No Travel.
  - Wind No Travel is ">=" 55.
"""

from __future__ import annotations

import math
from bisect import bisect_right
from dataclasses import dataclass

from .models import CheckpointRisk, RiskLevel, WeatherSample


@dataclass(frozen=True)
class Thresholds:
    # Inclusive lower bounds of MODERATE, HIGH, SEVERE.
    bands: tuple[float, float, float]
    no_travel: float
    no_travel_inclusive: bool


WIND = Thresholds(bands=(25.0, 35.0, 45.0), no_travel=55.0, no_travel_inclusive=True)
RAIN = Thresholds(bands=(0.10, 0.25, 0.50), no_travel=1.00, no_travel_inclusive=False)
SNOW = Thresholds(bands=(0.5, 1.0, 2.0), no_travel=3.0, no_travel_inclusive=False)

# Load rules (wind only; they can only raise a level).
HEAVY_LOAD_NO_TRAVEL_LB = 30_000  # wind 45-54 mph and load > this -> No Travel
HEAVY_LOAD_SEVERE_LB = 40_000  # wind 35-44 mph and load > this -> Severe


def classify_value(value: float, thresholds: Thresholds) -> RiskLevel:
    """Map one measurement to a level using its threshold table."""
    if math.isnan(value) or value < 0:
        raise ValueError(f"invalid weather value: {value}")
    at_no_travel = value >= thresholds.no_travel if thresholds.no_travel_inclusive else value > thresholds.no_travel
    if at_no_travel:
        return RiskLevel.NO_TRAVEL
    # bisect_right counts how many lower bounds are <= value: 0..3 == LOW..SEVERE.
    return RiskLevel(bisect_right(thresholds.bands, value))


def apply_load_rules(wind_level: RiskLevel, load_lb: float) -> RiskLevel:
    """Raise the wind level for heavy loads. Never lowers it."""
    if wind_level == RiskLevel.SEVERE and load_lb > HEAVY_LOAD_NO_TRAVEL_LB:
        return RiskLevel.NO_TRAVEL
    if wind_level == RiskLevel.HIGH and load_lb > HEAVY_LOAD_SEVERE_LB:
        return RiskLevel.SEVERE
    return wind_level


def classify_checkpoint(sample: WeatherSample, load_lb: float) -> CheckpointRisk:
    """Overall risk at one checkpoint: the worst of wind (load-adjusted), rain, snow."""
    if math.isnan(load_lb) or load_lb < 0:
        raise ValueError("load_lb must be a non-negative number")

    raw_wind = classify_value(sample.wind_mph, WIND)
    wind = apply_load_rules(raw_wind, load_lb)
    rain = classify_value(sample.rain_in_per_hr, RAIN)
    snow = classify_value(sample.snow_in_per_hr, SNOW)
    return CheckpointRisk(
        level=max(wind, rain, snow),
        wind_level=wind,
        rain_level=rain,
        snow_level=snow,
        load_escalated=wind > raw_wind,
    )
