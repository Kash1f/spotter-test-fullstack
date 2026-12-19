"""One error body for the whole API: {"error": {"code", "message", "details"?}}.

Our own provider errors are mapped to HTTP statuses here. Messages come from
`services/errors.py` and never contain a URL or token. A configuration error
is logged for the operator but the client only gets a generic message.
"""

from __future__ import annotations

import logging
from typing import Any

from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

from .services.errors import (
    BadUpstreamResponse,
    ConfigurationError,
    ExternalServiceError,
    NoRouteFound,
    UpstreamRejected,
    UpstreamUnavailable,
)

logger = logging.getLogger(__name__)

# (HTTP status, error code), checked in order.
_MAPPING: list[tuple[type[ExternalServiceError], int, str]] = [
    (NoRouteFound, 422, "no_route"),
    (UpstreamUnavailable, 503, "service_unavailable"),
    (UpstreamRejected, 502, "upstream_rejected"),
    (BadUpstreamResponse, 502, "bad_upstream_response"),
    (ConfigurationError, 500, "server_misconfigured"),
]

_MESSAGES = {
    "no_route": "No drivable route was found between these places.",
    "service_unavailable": "A weather or routing service is unavailable right now. Please try again shortly.",
    "upstream_rejected": "A weather or routing service rejected the request.",
    "bad_upstream_response": "A weather or routing service returned an unexpected response.",
    "server_misconfigured": "The server is not configured correctly.",
}


def error_body(code: str, message: str, details: Any = None) -> dict:
    body: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        body["details"] = details
    return {"error": body}


def handle_exception(exc: Exception, context: dict) -> Response | None:
    if isinstance(exc, ExternalServiceError):
        for error_type, status, code in _MAPPING:
            if isinstance(exc, error_type):
                logger.warning("external service error: %s", exc)
                return Response(error_body(code, _MESSAGES[code]), status=status)

    response = drf_exception_handler(exc, context)
    if response is None:
        return None  # unexpected error: let Django produce a 500

    if isinstance(exc, ValidationError):
        response.data = error_body("invalid_request", "The request is not valid.", details=response.data)
    elif isinstance(exc, Throttled):
        wait = f" Try again in {int(exc.wait) + 1} seconds." if exc.wait else ""
        response.data = error_body("rate_limited", "Too many requests." + wait)
    else:
        code = getattr(exc, "default_code", "error")
        response.data = error_body(str(code), str(getattr(exc, "detail", "Request failed.")))
    return response
