from datetime import datetime, timedelta, timezone

import pytest

from trips.domain.models import WeatherSample
from trips.domain.weather_lookup import nearest_hour_utc, pick_sample

UTC = timezone.utc


def at(hour, minute=0, second=0):
    return datetime(2026, 12, 20, hour, minute, second, tzinfo=UTC)


@pytest.mark.parametrize(
    "moment, expected",
    [
        (at(8, 0), at(8)),
        (at(8, 29, 59), at(8)),
        (at(8, 30), at(9)),  # half rounds up
        (at(8, 31), at(9)),
        (at(23, 45), datetime(2026, 12, 21, 0, tzinfo=UTC)),  # rolls over midnight
    ],
)
def test_nearest_hour(moment, expected):
    assert nearest_hour_utc(moment) == expected


def test_other_timezone_is_converted_to_utc():
    plus_five = timezone(timedelta(hours=5))
    moment = datetime(2026, 12, 20, 13, 10, tzinfo=plus_five)  # 08:10 UTC
    assert nearest_hour_utc(moment) == at(8)


def test_half_hour_offset_zone_uses_utc_clock():
    india = timezone(timedelta(hours=5, minutes=30))
    moment = datetime(2026, 12, 20, 14, 0, tzinfo=india)  # 08:30 UTC
    assert nearest_hour_utc(moment) == at(9)


def test_naive_datetime_rejected():
    with pytest.raises(ValueError):
        nearest_hour_utc(datetime(2026, 12, 20, 8, 0))


def test_pick_sample_returns_the_matching_hour():
    sample_8 = WeatherSample(10, 0, 0)
    sample_9 = WeatherSample(20, 0.1, 0)
    series = {at(8): sample_8, at(9): sample_9}
    assert pick_sample(series, at(8, 20)) is sample_8
    assert pick_sample(series, at(8, 40)) is sample_9


def test_missing_hour_gives_none_not_a_default():
    series = {at(8): WeatherSample(10, 0, 0)}
    assert pick_sample(series, at(12)) is None
    assert pick_sample({}, at(8)) is None
