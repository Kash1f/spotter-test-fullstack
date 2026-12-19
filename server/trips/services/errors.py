"""Errors raised by the external-service clients.

Messages here are shown in logs and may reach API responses, so they must
NEVER contain a URL or token (Mapbox puts the access token in the URL).
Phase 3 maps these classes to HTTP status codes.
"""

from __future__ import annotations


class ExternalServiceError(Exception):
    """Base class. `service` names the provider ("mapbox", "open-meteo")."""

    def __init__(self, service: str, message: str):
        super().__init__(f"{service}: {message}")
        self.service = service
        self.message = message


class ConfigurationError(ExternalServiceError):
    """Our side is misconfigured (e.g. no token)."""


class UpstreamUnavailable(ExternalServiceError):
    """Timeout, network failure, 5xx or rate limit. Retrying later may work."""


class UpstreamRejected(ExternalServiceError):
    """The provider refused the request (bad token, invalid input, 4xx)."""


class NoRouteFound(ExternalServiceError):
    """The provider found no drivable route between the points."""


class BadUpstreamResponse(ExternalServiceError):
    """The provider answered, but not in the shape or units we expect."""
