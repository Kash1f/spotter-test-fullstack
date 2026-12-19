"""Tiny stand-ins for `requests` objects so client tests never touch the network."""

from __future__ import annotations

from typing import Any, Optional


class FakeResponse:
    def __init__(self, body: Any = None, status_code: int = 200, invalid_json: bool = False):
        self._body = body
        self.status_code = status_code
        self._invalid_json = invalid_json

    def json(self) -> Any:
        if self._invalid_json:
            raise ValueError("not json")
        return self._body


class FakeSession:
    """Returns queued responses in order and records every call.

    A queued Exception instance is raised instead of returned.
    A queued callable is called with (url, params) to build the response.
    """

    def __init__(self, *responses: Any):
        self._queue = list(responses)
        self.calls: list[dict[str, Any]] = []

    def get(self, url: str, params: Optional[dict] = None, timeout: Optional[float] = None) -> FakeResponse:
        self.calls.append({"url": url, "params": dict(params or {}), "timeout": timeout})
        if not self._queue:
            raise AssertionError("FakeSession got more requests than responses were queued")
        item = self._queue.pop(0)
        if isinstance(item, Exception):
            raise item
        if callable(item):
            return item(url, params)
        return item


class FakeMapbox:
    """Stands in for MapboxClient: returns the given routes or raises the given error."""

    def __init__(self, routes=None, error: Optional[Exception] = None, places=None):
        self._routes = routes or []
        self._error = error
        self._places = places or []
        self.route_calls: list[tuple] = []
        self.geocode_calls: list[tuple] = []

    def get_routes(self, origin, destination, load_lb):
        self.route_calls.append((origin, destination, load_lb))
        if self._error is not None:
            raise self._error
        return list(self._routes)

    def geocode(self, query, limit=5):
        self.geocode_calls.append((query, limit))
        if self._error is not None:
            raise self._error
        return list(self._places)


class FakeWeather:
    """Stands in for OpenMeteoClient.

    `sample_for(coordinate, hour)` returns a WeatherSample or None (= no forecast).
    The fake builds one hourly series per point covering start..end (+1 h of slack).
    """

    def __init__(self, sample_for=None, error: Optional[Exception] = None, wrong_length: bool = False):
        self._sample_for = sample_for or (lambda coordinate, hour: None)
        self._error = error
        self._wrong_length = wrong_length
        self.calls: list[dict[str, Any]] = []

    def fetch_hourly(self, points, start, end):
        from datetime import timedelta

        self.calls.append({"points": list(points), "start": start, "end": end})
        if self._error is not None:
            raise self._error
        first = start.replace(minute=0, second=0, microsecond=0)
        hours = []
        moment = first
        while moment <= end + timedelta(hours=1):
            hours.append(moment)
            moment += timedelta(hours=1)
        series = []
        for point in points:
            by_hour = {}
            for hour in hours:
                sample = self._sample_for(point, hour)
                if sample is not None:
                    by_hour[hour] = sample
            series.append(by_hour)
        return series[:-1] if self._wrong_length else series


class FakeCache:
    """Minimal cache with the get/set interface of Django's cache."""

    def __init__(self):
        self.store: dict[str, Any] = {}
        self.ttls: list[int] = []

    def get(self, key: str, default: Any = None) -> Any:
        return self.store.get(key, default)

    def set(self, key: str, value: Any, timeout: Optional[int] = None) -> None:
        self.store[key] = value
        if timeout is not None:
            self.ttls.append(timeout)
