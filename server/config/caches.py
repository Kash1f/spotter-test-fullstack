"""Cache configuration: Redis when REDIS_URL is set, in-process memory otherwise.

Two things use the cache: the weather responses (30 minutes) and the rate-limit
counters. In memory they are per process, so with several gunicorn workers each
worker would count and cache on its own. Redis makes them shared.
"""

from __future__ import annotations

import logging
import time

from django.core.cache.backends.redis import RedisCache
from redis.backoff import NoBackoff
from redis.exceptions import RedisError
from redis.retry import Retry

logger = logging.getLogger(__name__)


def build_caches(redis_url: str) -> dict:
    """The CACHES setting for the given (possibly empty) Redis URL."""
    if redis_url:
        return {
            "default": {
                "BACKEND": "config.caches.ForgivingRedisCache",
                "LOCATION": redis_url,
                # Fail fast: by default redis-py retries with growing pauses (about 2 s per call when
                # Redis is down), which would make every request slow during an outage.
                "OPTIONS": {"socket_connect_timeout": 0.25, "socket_timeout": 0.25, "retry": Retry(NoBackoff(), 0)},
            }
        }
    return {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


class ForgivingRedisCache(RedisCache):
    """A Redis cache that never takes the API down when Redis is unreachable.

    Without this, a Redis outage would turn every analyze and geocode call into an
    HTTP 500, even though the cache is only an optimisation. Instead a failed read
    is a cache miss (the weather is fetched again) and a failed write is skipped.

    Circuit breaker: after one failure Redis is not tried again for `COOLDOWN_SECONDS`.
    Without it every request would pay the connection attempt again, and when the Redis
    container is gone even looking up its name can take several seconds in Docker.

    The cost: while Redis is down the rate limits cannot count, so they are not
    enforced. We accept that: staying available matters more than the limit.
    """

    COOLDOWN_SECONDS = 15.0
    # time.monotonic() value before which Redis is not tried. A CLASS attribute on purpose: Django makes
    # one cache object per thread, and the breaker must cover the whole process.
    _skip_until = 0.0

    def _guarded(self, operation: str, fallback, call):
        if time.monotonic() < self._skip_until:
            return fallback
        try:
            return call()
        except RedisError as error:
            ForgivingRedisCache._skip_until = time.monotonic() + self.COOLDOWN_SECONDS
            logger.warning("cache %s failed, skipping Redis for %ss: %s", operation, int(self.COOLDOWN_SECONDS), type(error).__name__)
            return fallback

    def get(self, key, default=None, version=None):
        return self._guarded("read", default, lambda: super(ForgivingRedisCache, self).get(key, default, version))

    def set(self, key, value, timeout=None, version=None):
        return self._guarded("write", None, lambda: super(ForgivingRedisCache, self).set(key, value, timeout, version))

    def add(self, key, value, timeout=None, version=None):
        return self._guarded("add", False, lambda: super(ForgivingRedisCache, self).add(key, value, timeout, version))
