from django.conf import settings
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response

from .api_docs import analyze_schema, geocode_schema, health_schema
from .serializers import AnalyzeRequestSerializer, GeocodeQuerySerializer, places_to_dict, result_to_dict
from .services import factory, trip_analyzer
from .throttles import AnalyzeThrottle, GeocodeThrottle


@health_schema
@api_view(["GET"])
def health(request):
    """Liveness probe used by the hosting platform and the frontend."""
    return Response({"status": "ok"})


@geocode_schema
@api_view(["GET"])
@throttle_classes([GeocodeThrottle])
def geocode(request):
    """Place suggestions for the search boxes: GET /api/geocode/?q=Dallas"""
    query = GeocodeQuerySerializer(data=request.query_params)
    query.is_valid(raise_exception=True)
    places = factory.get_mapbox_client().geocode(query.validated_data["q"], limit=5)
    return Response(places_to_dict(places))


@analyze_schema
@api_view(["POST"])
@throttle_classes([AnalyzeThrottle])
def analyze(request):
    """Routes, checkpoints, risk and a recommendation for one trip."""
    body = AnalyzeRequestSerializer(data=request.data)
    body.is_valid(raise_exception=True)
    result = trip_analyzer.analyze(
        body.to_trip_request(),
        mapbox=factory.get_mapbox_client(),
        weather=factory.get_weather_client(),
        simplify_tolerance_miles=settings.ROUTE_SIMPLIFY_TOLERANCE_MILES,
    )
    return Response(result_to_dict(result))
