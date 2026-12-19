"""Shared HTTP plumbing for the provider clients.

Two rules drive this file:
1. Every call has a timeout, and transient server errors get a small retry.
2. Errors NEVER include the request URL. Mapbox puts the access token in the
   query string, and `requests` exceptions print the full URL, so we catch
   them and raise our own errors with fixed, safe messages, outside the
   `except` block so the original exception is not attached to ours.
"""

from __future__ import annotations

from typing import Any, Iterable, Mapping, Optional

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from ..errors import BadUpstreamResponse, UpstreamRejected, UpstreamUnavailable

_MAX_DETAIL_CHARS = 200


def build_session() -> requests.Session:
    """A session that retries GETs on 502/503/504 (and connection errors) twice."""
    retry = Retry(
        total=2,
        backoff_factor=0.3,
        status_forcelist=(502, 503, 504),
        allowed_methods=("GET",),
        raise_on_status=False,  # hand the final response back so we can map it ourselves
    )
    session = requests.Session()
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


def get_json(
    session: Any,
    service: str,
    url: str,
    params: Mapping[str, Any],
    timeout: float,
    secrets: Iterable[str] = (),
) -> Any:
    """GET `url` and return the parsed JSON body, or raise one of our errors.

    `secrets` are values (like the access token) that must never appear in an
    error message, even if the provider echoes them back.
    """
    # Errors are raised AFTER the except block so the original exception (whose
    # text holds the URL and token) is not attached as __context__ at all.
    failure: Optional[str] = None
    response = None
    try:
        response = session.get(url, params=params, timeout=timeout)
    except requests.Timeout:
        failure = "request timed out"
    except requests.RequestException:
        failure = "network error"
    if failure is not None:
        raise UpstreamUnavailable(service, failure)

    status = response.status_code
    if status == 429 or status >= 500:
        raise UpstreamUnavailable(service, f"service unavailable (HTTP {status})")
    if status >= 400:
        raise UpstreamRejected(service, _rejection_message(response, status, secrets))

    try:
        return response.json()
    except ValueError:
        pass
    raise BadUpstreamResponse(service, "response was not valid JSON")


def _rejection_message(response: Any, status: int, secrets: Iterable[str]) -> str:
    detail = _provider_detail(response)
    for secret in secrets:
        if secret:
            detail = detail.replace(secret, "***")
    return f"request rejected (HTTP {status})" + (f": {detail}" if detail else "")


def _provider_detail(response: Any) -> str:
    """The provider's own explanation (e.g. Open-Meteo's `reason`), shortened."""
    try:
        body = response.json()
    except ValueError:
        return ""
    if not isinstance(body, dict):
        return ""
    detail: Optional[Any] = body.get("reason") or body.get("message")
    return str(detail)[:_MAX_DETAIL_CHARS] if detail else ""
