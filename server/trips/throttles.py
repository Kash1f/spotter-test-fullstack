"""Per-client rate limits, mainly to protect the small Mapbox quota.

Rates come from settings (REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]). The
counters live in Django's cache, so they are per process.
"""

from rest_framework.throttling import SimpleRateThrottle


class _ByClientAddress(SimpleRateThrottle):
    def get_cache_key(self, request, view):
        # No users exist, so the client is identified by its address.
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class AnalyzeThrottle(_ByClientAddress):
    scope = "analyze"


class GeocodeThrottle(_ByClientAddress):
    scope = "geocode"
