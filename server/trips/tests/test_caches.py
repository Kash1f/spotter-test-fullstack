"""The cache set-up: which backend is chosen, and that a dead Redis does not break the API."""

import logging
import time

import pytest

from config.caches import ForgivingRedisCache, build_caches


@pytest.fixture(autouse=True)
def reset_breaker():
    """The breaker is process-wide state: start every test with it closed."""
    ForgivingRedisCache._skip_until = 0.0
    yield
    ForgivingRedisCache._skip_until = 0.0


def test_the_breaker_is_shared_by_all_cache_objects_in_the_process():
    first = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})
    second = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})  # Django makes one per thread
    first.get("k")  # fails and opens the breaker
    started = time.monotonic()
    assert second.get("k", "x") == "x"
    assert time.monotonic() - started < 0.05  # skipped without a connection attempt


def test_no_redis_url_uses_in_process_memory():
    caches = build_caches("")
    assert caches["default"]["BACKEND"] == "django.core.cache.backends.locmem.LocMemCache"


def test_redis_url_selects_the_forgiving_redis_cache():
    caches = build_caches("redis://redis:6379/0")
    assert caches["default"]["BACKEND"] == "config.caches.ForgivingRedisCache"
    assert caches["default"]["LOCATION"] == "redis://redis:6379/0"


# Port 1 on localhost refuses the connection at once: a real, reproducible "Redis is down".
DEAD = "redis://127.0.0.1:1/0"
OPTIONS = build_caches(DEAD)["default"]["OPTIONS"]  # the same fail-fast options production uses


def test_unreachable_redis_read_is_a_miss_not_an_error(caplog):
    cache = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})
    with caplog.at_level(logging.WARNING):
        assert cache.get("k") is None
        assert cache.get("k", "fallback") == "fallback"
    assert "cache read failed" in caplog.text


def test_unreachable_redis_write_and_add_are_skipped(caplog):
    cache = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})
    with caplog.at_level(logging.WARNING):
        assert cache.set("k", 1, 60) is None
        assert cache.add("k", 1, 60) is False
    assert "cache write failed" in caplog.text  # the first failure trips the breaker...
    assert cache.add("k", 1, 60) is False  # ...so add() answers at once with its fallback


def test_the_log_never_contains_the_redis_address(caplog):
    cache = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})
    with caplog.at_level(logging.WARNING):
        cache.get("k")
    assert "127.0.0.1" not in caplog.text


def test_a_dead_redis_fails_fast_not_after_seconds():
    import time

    cache = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})
    started = time.monotonic()
    cache.get("k")
    cache.set("k", 1)
    assert time.monotonic() - started < 1.0


def test_after_one_failure_redis_is_not_tried_again_until_the_cooldown_ends():
    cache = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})
    cache.get("k")  # fails (about 0.25 s) and opens the breaker
    started = time.monotonic()
    for _ in range(50):
        assert cache.get("k", "x") == "x"
        assert cache.set("k", 1) is None
    assert time.monotonic() - started < 0.05  # 100 calls without touching the network


def test_the_cooldown_ends_and_redis_is_tried_again():
    cache = ForgivingRedisCache(DEAD, {"OPTIONS": OPTIONS})
    cache.get("k")
    assert ForgivingRedisCache._skip_until > time.monotonic()
    ForgivingRedisCache._skip_until = time.monotonic() - 1  # pretend the cooldown has passed
    started = time.monotonic()
    cache.get("k")  # tries (and fails) again, which takes real time
    assert time.monotonic() - started > 0.01
