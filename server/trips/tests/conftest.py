import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def clear_cache():
    """Throttle counters and the weather cache live in Django's cache; start every test clean."""
    cache.clear()
    yield
    cache.clear()
