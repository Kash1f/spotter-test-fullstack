"""Mapbox client: geocoding (text -> coordinates) and directions (routes).

It translates Mapbox JSON into our domain objects and nothing else; no risk
or weather logic lives here. The access token is sent as a query parameter
(Mapbox's design), so it is passed to `get_json` as a secret and no error
message ever contains a URL.

Documented facts used (from Mapbox docs; verified by the smoke test where noted):
- Directions: GET /directions/v5/mapbox/driving/{lon,lat;lon,lat}; coordinates
  are [lon, lat]; distance in meters, duration in seconds; `alternatives=true`
  gives at most 2 alternatives (3 routes); `max_weight` is metric tons (0-100).
- Geocoding v6: GET /search/geocode/v6/forward; GeoJSON features.
- Geocoding results must not be cached (terms of use), so we do not.
"""

from __future__ import annotations

import math
from typing import Any, Optional

from ...domain.geo import METERS_PER_MILE
from ...domain.models import Coordinate, Place, Route
from ..errors import BadUpstreamResponse, ConfigurationError, NoRouteFound, UpstreamRejected
from .http import get_json

SERVICE = "mapbox"
DIRECTIONS_URL = "https://api.mapbox.com/directions/v5/mapbox/driving"
GEOCODE_URL = "https://api.mapbox.com/search/geocode/v6/forward"

MAX_ROUTES = 3
POUNDS_PER_METRIC_TON = 2204.62262185
MAX_WEIGHT_TONS = 100.0  # Mapbox's upper limit for max_weight


class MapboxClient:
    def __init__(self, token: str, session: Any, timeout: float):
        self._token = token
        self._session = session
        self._timeout = timeout

    # -- geocoding ---------------------------------------------------------

    def geocode(self, query: str, limit: int = 5) -> list[Place]:
        """Places matching the typed text, best first. Never cached."""
        text = (query or "").strip()
        if not text:
            raise ValueError("query must not be blank")
        self._require_token()

        body = self._get(GEOCODE_URL, {"q": text, "limit": max(1, min(limit, 10)), "language": "en"})
        features = body.get("features") if isinstance(body, dict) else None
        if not isinstance(features, list):
            raise BadUpstreamResponse(SERVICE, "unexpected geocoding response shape")

        places = []
        for feature in features:
            place = _parse_place(feature)
            if place is not None:  # silently skip a malformed feature rather than fail the whole search
                places.append(place)
        return places

    # -- directions --------------------------------------------------------

    def get_routes(self, origin: Coordinate, destination: Coordinate, load_lb: float) -> list[Route]:
        """Up to three candidate routes from origin to destination."""
        self._require_token()
        path = f"{origin.lon:.6f},{origin.lat:.6f};{destination.lon:.6f},{destination.lat:.6f}"
        params: dict[str, Any] = {
            "alternatives": "true",
            "geometries": "geojson",
            "overview": "full",
            "annotations": "distance,duration",
        }
        tons = pounds_to_metric_tons(load_lb)
        if tons > 0:
            params["max_weight"] = tons

        body = self._get(f"{DIRECTIONS_URL}/{path}", params)
        if not isinstance(body, dict):
            raise BadUpstreamResponse(SERVICE, "unexpected directions response shape")

        code = body.get("code")
        if code == "NoRoute":
            raise NoRouteFound(SERVICE, "no drivable route between these places")
        if code != "Ok":
            raise UpstreamRejected(SERVICE, f"directions failed ({str(code)[:50]})")

        raw_routes = body.get("routes")
        if not isinstance(raw_routes, list):
            raise BadUpstreamResponse(SERVICE, "directions response has no routes")
        if not raw_routes:
            raise NoRouteFound(SERVICE, "no drivable route between these places")
        return [_parse_route(raw) for raw in raw_routes[:MAX_ROUTES]]

    # -- internals ---------------------------------------------------------

    def _require_token(self) -> None:
        if not self._token:
            raise ConfigurationError(SERVICE, "MAPBOX_ACCESS_TOKEN is not set")

    def _get(self, url: str, params: dict[str, Any]) -> Any:
        full_params = {**params, "access_token": self._token}
        return get_json(self._session, SERVICE, url, full_params, self._timeout, secrets=(self._token,))


def pounds_to_metric_tons(pounds: float) -> float:
    """Convert a load in pounds to metric tons, clamped to Mapbox's 0-100 range."""
    if math.isnan(pounds) or pounds < 0:
        raise ValueError("load must be a non-negative number")
    return round(min(pounds / POUNDS_PER_METRIC_TON, MAX_WEIGHT_TONS), 2)


def _parse_place(feature: Any) -> Optional[Place]:
    try:
        lon, lat = feature["geometry"]["coordinates"][:2]
        props = feature.get("properties") or {}
        name = str(props["name"])
        label = props.get("full_address") or (
            f"{name}, {props['place_formatted']}" if props.get("place_formatted") else name
        )
        return Place(name=name, label=str(label), coordinate=Coordinate(lat=float(lat), lon=float(lon)))
    except (KeyError, TypeError, ValueError, AttributeError):
        return None


def _parse_route(raw: Any) -> Route:
    try:
        coordinates = [Coordinate(lat=float(lat), lon=float(lon)) for lon, lat in raw["geometry"]["coordinates"]]
        distance_m = float(raw["distance"])
        duration_s = float(raw["duration"])
    except (KeyError, TypeError, ValueError):
        raise BadUpstreamResponse(SERVICE, "route is missing geometry, distance or duration") from None

    if len(coordinates) < 2 or not (math.isfinite(distance_m) and distance_m > 0) or not (
        math.isfinite(duration_s) and duration_s >= 0
    ):
        raise BadUpstreamResponse(SERVICE, "route has invalid geometry, distance or duration")

    return Route(
        coordinates=coordinates,
        distance_miles=distance_m / METERS_PER_MILE,
        duration_s=duration_s,
        segment_durations_s=_segment_durations(raw, expected=len(coordinates) - 1),
    )


def _segment_durations(raw: Any, expected: int) -> Optional[list[float]]:
    """Per-segment travel times, or None if they do not line up with the geometry.

    Mapbox gives one annotation list per leg. We only trust them when the
    combined count equals the number of polyline segments; otherwise the
    domain code falls back to time proportional to distance.
    """
    try:
        combined: list[float] = []
        for leg in raw["legs"]:
            combined.extend(float(d) for d in leg["annotation"]["duration"])
    except (KeyError, TypeError, ValueError):
        return None
    if len(combined) != expected or any(not math.isfinite(d) or d < 0 for d in combined):
        return None
    return combined
