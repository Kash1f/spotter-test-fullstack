import pytest

from trips.domain.metrics import compute_route_metrics, owned_miles
from trips.domain.models import RiskLevel

L, M, H, S, NT = (RiskLevel.LOW, RiskLevel.MODERATE, RiskLevel.HIGH, RiskLevel.SEVERE, RiskLevel.NO_TRAVEL)


def test_owned_miles_even_spacing():
    assert owned_miles([0, 25, 50, 75, 100]) == [12.5, 25, 25, 25, 12.5]


def test_owned_miles_short_last_interval_and_sums_to_total():
    owned = owned_miles([0, 25, 50, 60])
    assert owned == [12.5, 25, 17.5, 5]
    assert sum(owned) == 60


def test_owned_miles_requires_a_checkpoint():
    with pytest.raises(ValueError):
        owned_miles([])


def test_part1_worked_example():
    # Low, Moderate, High, Severe, Moderate over 100 miles at 25-mile spacing
    m = compute_route_metrics([0, 25, 50, 75, 100], [L, M, H, S, M], duration_s=7200)
    assert m.severe_miles == 25
    assert m.high_miles == 25
    assert m.no_travel_miles == 0
    assert m.avg_risk == pytest.approx(1.625)
    assert m.unknown_miles == 0
    assert m.distance_miles == 100 and m.duration_s == 7200


def test_no_travel_miles_counted_separately_from_severe():
    m = compute_route_metrics([0, 50, 100], [L, NT, S], 3600)
    assert m.no_travel_miles == 50
    assert m.severe_miles == 25
    assert m.avg_risk == pytest.approx((0 * 25 + 4 * 50 + 3 * 25) / 100)


def test_unknown_weather_is_excluded_not_treated_as_low():
    m = compute_route_metrics([0, 25, 50, 75, 100], [S, None, None, None, S], 3600)
    assert m.unknown_miles == 75  # three interior checkpoints own 25 mi each
    assert m.severe_miles == 25  # the two end checkpoints own 12.5 mi each
    assert m.avg_risk == 3.0  # only known miles count; unknown is not averaged in as 0


def test_all_unknown_gives_no_average():
    m = compute_route_metrics([0, 50, 100], [None, None, None], 3600)
    assert m.avg_risk is None
    assert m.unknown_miles == 100


def test_all_low_route_has_zero_risk_miles_and_zero_average():
    m = compute_route_metrics([0, 25, 50], [L, L, L], 1800)
    assert (m.no_travel_miles, m.severe_miles, m.high_miles, m.avg_risk) == (0, 0, 0, 0)


def test_mismatched_lengths_rejected():
    with pytest.raises(ValueError, match="same length"):
        compute_route_metrics([0, 50, 100], [L, L], 3600)
