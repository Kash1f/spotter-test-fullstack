"""OpenAPI descriptions for the three endpoints (shown at /api/docs/).

The request bodies reuse the real serializers, so the docs cannot drift from the validation.
Responses are built by `serializers.result_to_dict` (plain dicts), so their shape is described
here; `test_api_docs.py` checks these fields against a real response.
"""

from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers as s

from .serializers import AnalyzeRequestSerializer

_ERROR = inline_serializer(
    "ApiError",
    {
        "error": inline_serializer(
            "ApiErrorBody",
            {
                "code": s.CharField(help_text="Machine-readable, e.g. invalid_request, no_route, rate_limited."),
                "message": s.CharField(help_text="Safe to show to a user."),
                "details": s.JSONField(required=False, help_text="Per-field messages for validation errors."),
            },
        )
    },
)

_PLACE = inline_serializer(
    "Place",
    {"name": s.CharField(), "label": s.CharField(), "lat": s.FloatField(), "lon": s.FloatField()},
)

_CHECKPOINT = inline_serializer(
    "Checkpoint",
    {
        "index": s.IntegerField(),
        "lat": s.FloatField(),
        "lon": s.FloatField(),
        "distance_miles": s.FloatField(help_text="Miles from the origin along the route."),
        "eta": s.DateTimeField(help_text="When the truck reaches this checkpoint (UTC)."),
        "risk_by_hour": s.CharField(
            help_text="49 characters, one per forecast hour from heatmap_start: digits 0-4 = risk level, '-' = no forecast."
        ),
        "weather": s.JSONField(allow_null=True, help_text="wind_mph, rain_in_per_hr, snow_in_per_hr; null when no forecast covers the ETA."),
        "risk": s.JSONField(allow_null=True, help_text="level (LOW..NO_TRAVEL), wind_level, rain_level, snow_level, load_escalated; null when weather is unknown."),
    },
)

_METRICS = inline_serializer(
    "RouteMetrics",
    {
        "no_travel_miles": s.FloatField(),
        "severe_miles": s.FloatField(),
        "high_miles": s.FloatField(),
        "avg_risk": s.FloatField(allow_null=True),
        "unknown_miles": s.FloatField(),
        "weather_coverage": s.FloatField(help_text="Share of checkpoints with a forecast, 0 to 1."),
    },
)

_ROUTE = inline_serializer(
    "Route",
    {
        "index": s.IntegerField(),
        "rank": s.IntegerField(help_text="1 = recommended."),
        "recommended": s.BooleanField(),
        "distance_miles": s.FloatField(),
        "duration_s": s.IntegerField(),
        "metrics": _METRICS,
        "geometry": s.ListField(child=s.ListField(child=s.FloatField()), help_text="[lon, lat] pairs."),
        "checkpoints": s.ListField(child=_CHECKPOINT),
    },
)

_ANALYZE_RESPONSE = inline_serializer(
    "AnalyzeResponse",
    {
        "recommended_index": s.IntegerField(),
        "recommended_has_no_travel": s.BooleanField(),
        "reason": s.CharField(help_text="One sentence on why the recommended route won."),
        "routing_profile": s.CharField(),
        "heatmap_start": s.DateTimeField(help_text="Forecast hour 0 (UTC)."),
        "heatmap_hours": s.IntegerField(),
        "warnings": s.ListField(child=s.CharField()),
        "routes": s.ListField(child=_ROUTE),
    },
)

health_schema = extend_schema(
    summary="Health check",
    responses=inline_serializer("Health", {"status": s.CharField()}),
)

geocode_schema = extend_schema(
    summary="Place suggestions",
    description="Up to 5 matching places for a search box. Rate limited per client.",
    parameters=[OpenApiParameter("q", str, description="2 to 100 characters, e.g. Dallas")],
    request=None,
    responses={200: inline_serializer("GeocodeResponse", {"places": s.ListField(child=_PLACE)}), 400: _ERROR, 429: _ERROR},
)

analyze_schema = extend_schema(
    summary="Compare routes for a trip",
    description=(
        "Up to 3 routes with weather checked at each checkpoint, a risk level for each, "
        "and a recommendation. Rate limited per client. Spends one routing request per call."
    ),
    request=AnalyzeRequestSerializer,
    responses={200: _ANALYZE_RESPONSE, 400: _ERROR, 422: _ERROR, 429: _ERROR, 502: _ERROR, 503: _ERROR},
)
