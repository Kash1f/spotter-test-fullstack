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
