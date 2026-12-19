"""Plain data carriers shared by the domain modules.

These are deliberately framework-free dataclasses (no Django models, no
serializers). All distances are in miles, all durations in seconds, all
datetimes timezone-aware.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from enum import IntEnum
from typing import NamedTuple, Optional


class RiskLevel(IntEnum):
    """Ordered so that comparison and max() work naturally."""

    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


class Coordinate(NamedTuple):
    """A point on Earth. Note the order: latitude first, longitude second.

    (GeoJSON and Mapbox use [lon, lat]; conversion happens in the API clients.)
    """

    lat: float
    lon: float


@dataclass(frozen=True)
class Place:
    """A geocoded search result."""

    name: str  # short name, e.g. "Dallas"
    label: str  # full description, e.g. "Dallas, Texas, United States"
    coordinate: Coordinate


@dataclass(frozen=True)
class Route:
    """One candidate route as returned by the routing provider."""

    coordinates: list[Coordinate]
    distance_miles: float  # total as reported by the router
    duration_s: float  # total as reported by the router
    # Optional travel time of each polyline segment (len == len(coordinates) - 1).
    # When present it gives realistic ETAs; otherwise time is proportional to distance.
    segment_durations_s: Optional[list[float]] = None


@dataclass(frozen=True)
class Checkpoint:
    index: int
    coordinate: Coordinate
    distance_miles: float  # cumulative distance from origin
    elapsed_s: float  # cumulative travel time from origin
    eta: datetime  # timezone-aware (UTC)


@dataclass(frozen=True)
class WeatherSample:
    """Forecast conditions at one place and hour, already in spec units."""

    wind_mph: float
    rain_in_per_hr: float
    snow_in_per_hr: float


@dataclass(frozen=True)
class CheckpointRisk:
    level: RiskLevel
    wind_level: RiskLevel  # after load rules
    rain_level: RiskLevel
    snow_level: RiskLevel
    load_escalated: bool  # True if a load rule raised the wind level


@dataclass(frozen=True)
class RouteMetrics:
    distance_miles: float
    duration_s: float
    no_travel_miles: float
    severe_miles: float
    high_miles: float
    # Mile-weighted mean of the 0-4 risk scale over miles with known weather.
    # None when no checkpoint has weather data.
    avg_risk: Optional[float]
    unknown_miles: float  # miles whose weather could not be determined
