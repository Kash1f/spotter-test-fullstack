"""Request validation and response shaping for the API.

Input: DRF serializers (clear per-field error messages).
Output: `result_to_dict` builds plain JSON-ready dicts, so the response shape
is visible in one place.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

from django.utils.dateparse import parse_datetime
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .domain.geo import haversine_miles
from .domain.heatmap import HEATMAP_HOURS
from .domain.models import Coordinate, Place
from .services.trip_analyzer import AnalysisResult, CheckpointResult, RouteResult, TripRequest

INTERVAL_CHOICES = (10, 25, 50)
MAX_LOAD_LB = 200_000
MIN_TRIP_MILES = 0.5  # origin and destination closer than this are treated as the same place


# ---- input ----------------------------------------------------------------


def _finite(value: float) -> float:
    if not math.isfinite(value):
        raise serializers.ValidationError("A finite number is required.")
    return value


@extend_schema_field({"type": "string", "format": "date-time", "example": "2026-12-21T08:00:00-06:00"})
class AwareDateTimeField(serializers.Field):
    """ISO 8601 datetime that MUST carry a timezone ("Z" or an offset).

    DRF's own DateTimeField silently treats a naive time as UTC. For a trip
    planner that is a trap ("8:00" in whose timezone?), so we refuse it.
    """

    default_error_messages = {
        "invalid": "Enter a valid ISO 8601 datetime, for example 2026-12-21T08:00:00-06:00.",
        "naive": "The datetime must include a timezone, such as Z or -06:00.",
    }

    def to_internal_value(self, data: Any) -> datetime:
        if not isinstance(data, str):
            self.fail("invalid")
        try:
            parsed = parse_datetime(data)
        except ValueError:
            parsed = None
        if parsed is None:
            self.fail("invalid")
        if parsed.tzinfo is None or parsed.utcoffset() is None:
            self.fail("naive")
        return parsed.astimezone(timezone.utc)

    def to_representation(self, value: datetime) -> str:
        return value.isoformat()


class PointSerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=-90, max_value=90, validators=[_finite])
    lon = serializers.FloatField(min_value=-180, max_value=180, validators=[_finite])
    label = serializers.CharField(required=False, allow_blank=True, max_length=200)


class AnalyzeRequestSerializer(serializers.Serializer):
    origin = PointSerializer()
    destination = PointSerializer()
    departure_time = AwareDateTimeField()
    load_lb = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LB, validators=[_finite])
    interval_miles = serializers.ChoiceField(choices=INTERVAL_CHOICES, default=25)

    def validate(self, attrs: dict) -> dict:
        origin = Coordinate(attrs["origin"]["lat"], attrs["origin"]["lon"])
        destination = Coordinate(attrs["destination"]["lat"], attrs["destination"]["lon"])
        if haversine_miles(origin, destination) < MIN_TRIP_MILES:
            raise serializers.ValidationError("Origin and destination are too close together.")
        return attrs

    def to_trip_request(self) -> TripRequest:
        """Call after is_valid()."""
        data = self.validated_data
        return TripRequest(
            origin=Coordinate(data["origin"]["lat"], data["origin"]["lon"]),
            destination=Coordinate(data["destination"]["lat"], data["destination"]["lon"]),
            departure=data["departure_time"],
            load_lb=float(data["load_lb"]),
            interval_miles=float(data["interval_miles"]),
        )


class GeocodeQuerySerializer(serializers.Serializer):
    q = serializers.CharField(min_length=2, max_length=100, trim_whitespace=True)


# ---- output ---------------------------------------------------------------


def places_to_dict(places: list[Place]) -> dict:
    return {
        "places": [
            {"name": p.name, "label": p.label, "lat": p.coordinate.lat, "lon": p.coordinate.lon} for p in places
        ]
    }


def result_to_dict(result: AnalysisResult) -> dict:
    """The JSON body of a successful /api/analyze/ response."""
    return {
        "recommended_index": result.recommended_index,
        "recommended_has_no_travel": result.recommended_has_no_travel,
        "reason": result.reason,
        "routing_profile": "mapbox/driving",
        # Heatmap hour 0 refers to this UTC hour; hour k is k hours later (0..heatmap_hours-1).
        "heatmap_start": result.heatmap_start.isoformat().replace("+00:00", "Z"),
        "heatmap_hours": HEATMAP_HOURS,
        "warnings": result.warnings,
        "routes": [_route_to_dict(r) for r in result.routes],
    }


def _route_to_dict(r: RouteResult) -> dict:
    m = r.metrics
    return {
        "index": r.index,
        "rank": r.rank,
        "recommended": r.recommended,
        "distance_miles": round(r.route.distance_miles, 1),
        "duration_s": round(r.route.duration_s),
        "metrics": {
            "no_travel_miles": round(m.no_travel_miles, 1),
            "severe_miles": round(m.severe_miles, 1),
            "high_miles": round(m.high_miles, 1),
            "avg_risk": None if m.avg_risk is None else round(m.avg_risk, 3),
            "unknown_miles": round(m.unknown_miles, 1),
            "weather_coverage": round(r.weather_coverage, 3),
        },
        # GeoJSON order [lon, lat], ready for the map. About 1 m precision.
        "geometry": [[round(p.lon, 5), round(p.lat, 5)] for p in r.geometry],
        "checkpoints": [_checkpoint_to_dict(c) for c in r.checkpoints],
    }


def _checkpoint_to_dict(c: CheckpointResult) -> dict:
    cp = c.checkpoint
    return {
        "index": cp.index,
        "lat": round(cp.coordinate.lat, 5),
        "lon": round(cp.coordinate.lon, 5),
        "distance_miles": round(cp.distance_miles, 1),
        # Whole seconds: browsers differ on parsing more than 3 fractional digits.
        "eta": cp.eta.replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        # One character per forecast hour: 0-4 risk level, "-" = no forecast (see domain/heatmap.py).
        "risk_by_hour": c.risk_by_hour,
        "weather": None
        if c.weather is None
        else {
            "wind_mph": round(c.weather.wind_mph, 1),
            "rain_in_per_hr": round(c.weather.rain_in_per_hr, 3),
            "snow_in_per_hr": round(c.weather.snow_in_per_hr, 3),
        },
        "risk": None
        if c.risk is None
        else {
            "level": c.risk.level.name,
            "wind_level": c.risk.wind_level.name,
            "rain_level": c.risk.rain_level.name,
            "snow_level": c.risk.snow_level.name,
            "load_escalated": c.risk.load_escalated,
        },
    }
