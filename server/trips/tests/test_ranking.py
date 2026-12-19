import pytest

from trips.domain.models import RouteMetrics
from trips.domain.ranking import _bucket, rank_routes


def metrics(severe=0.0, high=0.0, avg=1.0, hours=5.0, no_travel=0.0):
    return RouteMetrics(
        distance_miles=300,
        duration_s=hours * 3600,
        no_travel_miles=no_travel,
        severe_miles=severe,
        high_miles=high,
        avg_risk=avg,
        unknown_miles=0,
    )


def test_part1_example_fewer_high_miles_beats_faster_and_lower_average():
    a = metrics(severe=0, high=30, avg=1.2, hours=6)
    b = metrics(severe=0, high=25, avg=1.5, hours=7)
    c = metrics(severe=10, high=0, avg=0.5, hours=4)
    result = rank_routes([a, b, c])
    assert result.order == [1, 0, 2]
    assert result.recommended_index == 1


def test_severe_miles_dominate_everything_else():
    safe_slow = metrics(severe=0, high=90, avg=2.5, hours=20)
    risky_fast = metrics(severe=5, high=0, avg=0.1, hours=2)
    assert rank_routes([risky_fast, safe_slow]).recommended_index == 1


def test_no_travel_miles_rank_above_severe_miles():
    impassable = metrics(no_travel=20, severe=0)
    severe_only = metrics(no_travel=0, severe=100)
    result = rank_routes([impassable, severe_only])
    assert result.recommended_index == 1
    assert not result.recommended_has_no_travel


def test_average_risk_breaks_ties_when_miles_equal():
    result = rank_routes([metrics(avg=1.4), metrics(avg=1.1)])
    assert result.recommended_index == 1


def test_travel_time_is_last_tiebreaker():
    result = rank_routes([metrics(hours=7), metrics(hours=5.5)])
    assert result.recommended_index == 1


def test_tolerance_lets_time_decide_when_miles_differ_negligibly():
    # 0.2 mi of extra High is "practically equal"; avg equal; faster route wins.
    slow_cleaner = metrics(high=10.0, hours=8)
    fast_slightly_worse = metrics(high=10.2, hours=5)
    assert rank_routes([slow_cleaner, fast_slightly_worse]).recommended_index == 1


def test_meaningful_mile_difference_still_beats_speed():
    assert rank_routes([metrics(high=10, hours=8), metrics(high=14, hours=5)]).recommended_index == 0


def test_exact_ties_keep_provider_order():
    assert rank_routes([metrics(), metrics(), metrics()]).order == [0, 1, 2]


def test_unknown_average_sorts_after_known():
    unknown = metrics(avg=None)
    known = metrics(avg=2.0)
    assert rank_routes([unknown, known]).recommended_index == 1


def test_flags_when_best_route_still_has_no_travel_miles():
    result = rank_routes([metrics(no_travel=30), metrics(no_travel=60)])
    assert result.recommended_index == 0
    assert result.recommended_has_no_travel


def test_single_route_is_recommended():
    assert rank_routes([metrics()]).order == [0]


def test_empty_input_rejected():
    with pytest.raises(ValueError):
        rank_routes([])


def test_bucket_rounds_halves_up_not_to_even():
    # Python's round() would give 0 for 0.5 and 2 for 1.5 / 2.5; we always round halves up.
    assert [_bucket(x, 1.0) for x in (0.5, 1.5, 2.5)] == [1, 2, 3]
    assert _bucket(0.49, 1.0) == 0 and _bucket(0.0, 1.0) == 0


# ---- the reason sentence (mirrors the criteria order of ranking_key) -------


def test_reason_single_route():
    assert rank_routes([metrics()]).reason == "The only route available."


def test_reason_names_the_first_criterion_that_separates_the_top_two():
    assert rank_routes([metrics(no_travel=25), metrics(no_travel=0)]).reason == "Fewest No Travel miles."
    assert rank_routes([metrics(severe=22), metrics(severe=0)]).reason == "Fewest Severe miles."
    assert rank_routes([metrics(severe=5, high=31), metrics(severe=5, high=12)]).reason == "Fewest High miles."
    assert (
        rank_routes([metrics(high=31), metrics(high=12)]).reason
        == "Fewest High miles among routes with no Severe miles."
    )
    assert rank_routes([metrics(avg=0.5), metrics(avg=0.3)]).reason == "Lowest average risk."
    assert "shortest travel time" in rank_routes([metrics(avg=0.3, hours=6), metrics(avg=0.3, hours=5)]).reason


def test_reason_uses_the_same_buckets_as_the_decision():
    # 0.3 mi vs 0.4 mi of Severe are the same 1-mile bucket (0): a tie, so not "Fewest Severe miles".
    result = rank_routes([metrics(severe=0.4, avg=0.5), metrics(severe=0.3, avg=0.3)])
    assert result.reason == "Lowest average risk."
