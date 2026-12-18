import pytest

from trips.domain.models import RiskLevel, WeatherSample
from trips.domain.risk import RAIN, SNOW, WIND, apply_load_rules, classify_checkpoint, classify_value

L, M, H, S, NT = (RiskLevel.LOW, RiskLevel.MODERATE, RiskLevel.HIGH, RiskLevel.SEVERE, RiskLevel.NO_TRAVEL)


@pytest.mark.parametrize(
    "mph, expected",
    [(0, L), (24.9, L), (25, M), (34.9, M), (35, H), (44.9, H), (45, S), (54.9, S), (55, NT), (80, NT)],
)
def test_wind_bands_and_boundaries(mph, expected):
    assert classify_value(mph, WIND) == expected


@pytest.mark.parametrize(
    "rain, expected",
    [(0, L), (0.099, L), (0.10, M), (0.249, M), (0.25, H), (0.499, H), (0.50, S), (1.00, S), (1.001, NT), (3, NT)],
)
def test_rain_bands_and_boundaries(rain, expected):
    assert classify_value(rain, RAIN) == expected


@pytest.mark.parametrize(
    "snow, expected",
    [(0, L), (0.49, L), (0.5, M), (0.99, M), (1.0, H), (1.99, H), (2.0, S), (3.0, S), (3.01, NT)],
)
def test_snow_bands_and_boundaries(snow, expected):
    assert classify_value(snow, SNOW) == expected


@pytest.mark.parametrize("bad", [-1, float("nan")])
def test_invalid_measurements_rejected(bad):
    with pytest.raises(ValueError):
        classify_value(bad, WIND)


# --- load rules ---------------------------------------------------------


def test_heavy_load_escalates_high_wind_to_severe():
    assert apply_load_rules(H, 40_001) == S
    assert apply_load_rules(H, 40_000) == H  # strictly greater than


def test_heavy_load_escalates_severe_wind_to_no_travel():
    assert apply_load_rules(S, 30_001) == NT
    assert apply_load_rules(S, 30_000) == S  # strictly greater than


def test_load_rules_never_lower_or_touch_other_levels():
    for level in (L, M):
        assert apply_load_rules(level, 80_000) == level
    assert apply_load_rules(NT, 0) == NT


def test_spec_worked_example_wind_40_with_two_loads():
    sample = WeatherSample(wind_mph=40, rain_in_per_hr=0.12, snow_in_per_hr=0)
    light = classify_checkpoint(sample, 35_000)
    heavy = classify_checkpoint(sample, 45_000)
    assert (light.level, light.load_escalated) == (H, False)
    assert (heavy.level, heavy.load_escalated) == (S, True)
    assert light.rain_level == M and light.snow_level == L


def test_wind_50_with_32000_lb_is_no_travel_but_28000_is_severe():
    sample = WeatherSample(50, 0, 0)
    assert classify_checkpoint(sample, 32_000).level == NT
    assert classify_checkpoint(sample, 28_000).level == S


def test_wind_55_is_no_travel_for_any_load():
    assert classify_checkpoint(WeatherSample(55, 0, 0), 0).level == NT


def test_overall_level_is_worst_hazard_not_an_average():
    # wind Low, rain Severe, snow Low
    risk = classify_checkpoint(WeatherSample(10, 0.7, 0), 20_000)
    assert risk.level == S
    assert risk.wind_level == L and risk.rain_level == S


def test_snow_can_dominate():
    assert classify_checkpoint(WeatherSample(5, 0, 3.5), 10_000).level == NT


def test_load_rule_does_not_apply_to_rain_or_snow():
    # Heavy load, light wind, severe rain: stays Severe (no escalation).
    risk = classify_checkpoint(WeatherSample(10, 0.7, 0), 80_000)
    assert risk.level == S and not risk.load_escalated


def test_invalid_load_rejected():
    with pytest.raises(ValueError, match="load_lb"):
        classify_checkpoint(WeatherSample(0, 0, 0), -1)
    with pytest.raises(ValueError, match="load_lb"):
        classify_checkpoint(WeatherSample(0, 0, 0), float("nan"))
