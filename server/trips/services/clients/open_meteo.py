"""Open-Meteo hourly forecast client.

Turns the provider's JSON into `{utc_hour: WeatherSample}` per location, in
the units the risk rules use (mph, inches/hour).

Facts this code relies on (verified with real calls):
- Several locations in one request return a JSON LIST in request order; a
  single location returns a plain object, so we handle both.
- Timestamps are UTC strings like "2026-12-20T08:00" when timezone=GMT.
- 100 locations per request works; 400 failed, so we chunk at 100.
- Start/end must lie inside the forecast range or the API answers HTTP 400.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional, Sequence

from ...domain.models import Coordinate, WeatherSample
from ..errors import BadUpstreamResponse, UpstreamRejected
from .http import get_json

SERVICE = "open-meteo"
CHUNK_SIZE = 100
HOURLY_FIELDS = ("wind_speed_10m", "rain", "showers", "snowfall")
EXPECTED_UNITS = {"wind_speed_10m": "mp/h", "rain": "inch", "showers": "inch", "snowfall": "inch"}

# Observed range (not documented): about 3 months back to 15 days ahead.
# We stay a little inside both edges.
MAX_DAYS_BACK = 80
MAX_DAYS_AHEAD = 14

_TIME_FORMAT = "%Y-%m-%dT%H:%M"

Series = dict[datetime, WeatherSample]


class OpenMeteoClient:
    def __init__(
        self,
        base_url: str,
        session: Any,
        timeout: float,
        cache: Any,
        ttl_seconds: int,
        clock: Optional[Callable[[], datetime]] = None,
    ):
        self._base_url = base_url
        self._session = session
        self._timeout = timeout
        self._cache = cache
        self._ttl = ttl_seconds
        self._clock = clock or (lambda: datetime.now(timezone.utc))

    def fetch_hourly(self, points: Sequence[Coordinate], start: datetime, end: datetime) -> list[Series]:
        """Hourly forecasts for each point between start and end (inclusive).

        The result has one entry per input point, in the same order. A point
        (or hour) we could not get is simply absent: callers treat that as
        unknown, never as calm weather.
        """
        if not points:
            return []
        window = self._clamp_window(start, end)
        if window is None:  # entire window is outside what the provider can forecast
            return [{} for _ in points]
        start_hour, end_hour = window

        # Round to ~1 km. Nearby checkpoints share a cache entry, and the
        # coordinates we send are exactly the ones we key the cache on.
        keys = [(round(p.lat, 2), round(p.lon, 2)) for p in points]
        found: dict[tuple[float, float], Series] = {}
        missing: list[tuple[float, float]] = []
        for key in dict.fromkeys(keys):  # unique, order preserved
            cached = self._cache.get(self._cache_key(key, start_hour, end_hour))
            if cached is None:
                missing.append(key)
            else:
                found[key] = cached

        for i in range(0, len(missing), CHUNK_SIZE):
            chunk = missing[i : i + CHUNK_SIZE]
            for key, series in zip(chunk, self._request(chunk, start_hour, end_hour)):
                found[key] = series
                self._cache.set(self._cache_key(key, start_hour, end_hour), series, self._ttl)

        return [found[key] for key in keys]

    # -- internals ---------------------------------------------------------

    def _clamp_window(self, start: datetime, end: datetime) -> Optional[tuple[datetime, datetime]]:
        for name, moment in (("start", start), ("end", end)):
            if moment.tzinfo is None or moment.utcoffset() is None:
                raise ValueError(f"{name} must be timezone-aware")
        if end < start:
            raise ValueError("end must not be before start")

        now = self._clock().astimezone(timezone.utc)
        earliest = (now - timedelta(days=MAX_DAYS_BACK)).replace(minute=0, second=0, microsecond=0)
        latest = (now + timedelta(days=MAX_DAYS_AHEAD)).replace(minute=0, second=0, microsecond=0)

        start_hour = start.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
        end_utc = end.astimezone(timezone.utc)
        end_hour = end_utc.replace(minute=0, second=0, microsecond=0)
        if end_utc > end_hour:  # round up so the "nearest hour" of the last ETA is included
            end_hour += timedelta(hours=1)

        start_hour = max(start_hour, earliest)
        end_hour = min(end_hour, latest)
        if start_hour > end_hour:
            return None
        return start_hour, end_hour

    @staticmethod
    def _cache_key(key: tuple[float, float], start_hour: datetime, end_hour: datetime) -> str:
        return f"open-meteo:{key[0]:.2f},{key[1]:.2f}:{start_hour:{_TIME_FORMAT}}:{end_hour:{_TIME_FORMAT}}"

    def _request(self, chunk: list[tuple[float, float]], start_hour: datetime, end_hour: datetime) -> list[Series]:
        params = {
            "latitude": ",".join(f"{lat:.2f}" for lat, _ in chunk),
            "longitude": ",".join(f"{lon:.2f}" for _, lon in chunk),
            "hourly": ",".join(HOURLY_FIELDS),
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timezone": "GMT",
            "start_hour": f"{start_hour:{_TIME_FORMAT}}",
            "end_hour": f"{end_hour:{_TIME_FORMAT}}",
        }
        body = get_json(self._session, SERVICE, self._base_url, params, self._timeout)
        locations = self._as_location_list(body, expected=len(chunk))
        return [self._parse_location(location) for location in locations]

    @staticmethod
    def _as_location_list(body: Any, expected: int) -> list[dict]:
        if isinstance(body, dict):
            if body.get("error"):
                raise UpstreamRejected(SERVICE, f"request rejected: {str(body.get('reason', ''))[:200]}")
            body = [body]  # a single location comes back as a bare object
        if not isinstance(body, list) or len(body) != expected or not all(isinstance(x, dict) for x in body):
            raise BadUpstreamResponse(SERVICE, "unexpected response shape")
        return body

    @staticmethod
    def _parse_location(location: dict) -> Series:
        hourly = location.get("hourly")
        units = location.get("hourly_units")
        if not isinstance(hourly, dict) or not isinstance(units, dict):
            raise BadUpstreamResponse(SERVICE, "missing hourly data")
        for field, expected_unit in EXPECTED_UNITS.items():
            if units.get(field) != expected_unit:
                # Wrong units would silently corrupt every risk level, so refuse.
                raise BadUpstreamResponse(SERVICE, f"unexpected unit for {field}")

        times = hourly.get("time")
        columns = [hourly.get(field) for field in HOURLY_FIELDS]
        if not isinstance(times, list) or any(not isinstance(c, list) or len(c) != len(times) for c in columns):
            raise BadUpstreamResponse(SERVICE, "hourly arrays are inconsistent")

        series: Series = {}
        for time_text, wind, rain, showers, snow in zip(times, *columns):
            if None in (wind, rain, showers, snow):
                continue  # incomplete hour: leave it out so it counts as unknown
            try:
                moment = datetime.strptime(time_text, _TIME_FORMAT).replace(tzinfo=timezone.utc)
            except (TypeError, ValueError):
                raise BadUpstreamResponse(SERVICE, "unreadable timestamp") from None
            series[moment] = WeatherSample(
                wind_mph=float(wind),
                rain_in_per_hr=float(rain) + float(showers),
                snow_in_per_hr=float(snow),
            )
        return series
