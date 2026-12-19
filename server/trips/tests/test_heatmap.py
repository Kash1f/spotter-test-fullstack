"""risk_by_hour: the per-hour risk string behind the heatmap slider."""

from datetime import datetime, timedelta, timezone

from trips.domain.heatmap import HEATMAP_HOURS, UNKNOWN_CHAR, risk_by_hour
from trips.domain.models import WeatherSample

START = datetime(2026, 12, 21, 8, 0, tzinfo=timezone.utc)


def at(hours):
    return START + timedelta(hours=hours)


def sample(wind=5, rain=0.0, snow=0.0):
    return WeatherSample(wind_mph=wind, rain_in_per_hr=rain, snow_in_per_hr=snow)


def test_it_covers_hours_zero_to_forty_eight():
    assert HEATMAP_HOURS == 49
    assert len(risk_by_hour({}, START, 0)) == 49


def test_missing_hours_are_unknown_not_low():
    assert risk_by_hour({}, START, 0) == UNKNOWN_CHAR * 49


def test_each_hour_gets_its_own_level():
    series = {at(0): sample(5), at(1): sample(40), at(2): sample(50), at(3): sample(60)}
    s = risk_by_hour(series, START, 0)
    assert s[:4] == "0234"  # Low, High (35-44), Severe (45-54), No Travel (55+)
    assert s[4:] == UNKNOWN_CHAR * 45


def test_the_worst_hazard_wins_for_an_hour():
    series = {at(0): sample(wind=5, rain=0.5, snow=0.0)}
    assert risk_by_hour(series, START, 0)[0] != "0"


def test_the_load_rule_raises_wind_risk():
    series = {at(0): sample(wind=41)}
    assert risk_by_hour(series, START, 20_000)[0] == "2"  # High
    assert risk_by_hour(series, START, 45_000)[0] == "3"  # Severe, load over 40,000 lb


def test_hours_outside_the_window_are_ignored():
    series = {at(-1): sample(60), at(49): sample(60)}
    assert risk_by_hour(series, START, 0) == UNKNOWN_CHAR * 49
