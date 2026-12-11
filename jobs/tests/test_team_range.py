"""Tests for the projected points range of a whole eleven (team_range.py).

Run from the jobs/ folder with:  python -m pytest tests/test_team_range.py
"""

import random
from types import SimpleNamespace

import pytest

from squadsense import rules
from squadsense.team_range import RangeCall, coverage, fit_scale, points_range, simulate_team


class FlatFixtures:
    """A fixture model where every club concedes `goals` a match and attacks at the league average."""

    def __init__(self, goals=1.2):
        self.goals = goals

    def expected_goals(self, attacking_team, defending_team, is_home):
        return self.goals

    def attack_multiplier(self, team_id, opponent, is_home, weight=None):
        return 1.0


def rates(chance_60=0.9, xg=0.3, xa=0.2):
    """Per-90 rates for a made-up player who usually starts."""
    return SimpleNamespace(
        chance_60_minutes=chance_60, chance_under_60=0.05, minutes_when_starting=88, minutes_when_subbed=25,
        xg_per_90=xg, xa_per_90=xa, defensive_contribution_rate=0.2, saves_per_90=0.0, own_data_share=1.0,
    )


def entry(player_id, team, position=rules.MIDFIELDER, multiplier=1, chance_60=0.9):
    """One starter: (player, rates, matches, multiplier)."""
    match = {"opponent": 99, "is_home": True}
    return ({"id": player_id, "team": team, "element_type": position}, rates(chance_60), [match], multiplier)


def eleven(team_for=lambda index: index):
    """Eleven made-up starters, the first one captain."""
    return [entry(index + 1, team_for(index), multiplier=2 if index == 0 else 1) for index in range(11)]


def test_simulation_is_the_same_on_every_run():
    first = simulate_team(eleven(), FlatFixtures(), simulations=300, seed=7)
    second = simulate_team(eleven(), FlatFixtures(), simulations=300, seed=7)
    assert first == second


def test_captain_counts_his_multiplier():
    one = [entry(1, 1, multiplier=1)]
    doubled = [entry(1, 1, multiplier=2)]
    plain = simulate_team(one, FlatFixtures(), simulations=500, seed=3)
    captain = simulate_team(doubled, FlatFixtures(), simulations=500, seed=3)
    assert captain == [points * 2 for points in plain]


def test_teammates_share_a_clean_sheet():
    # Four defenders at one club keep or lose the clean sheet together, so their
    # total is more spread out than four defenders at four different clubs.
    def defenders(same_club):
        return [entry(index, 1 if same_club else index, rules.DEFENDER, chance_60=1.0) for index in range(4)]

    def spread(totals):
        mean = sum(totals) / len(totals)
        return sum((total - mean) ** 2 for total in totals) / len(totals)

    together = simulate_team(defenders(True), FlatFixtures(), simulations=3000, seed=5)
    apart = simulate_team(defenders(False), FlatFixtures(), simulations=3000, seed=5)
    assert spread(together) > spread(apart) * 1.3


def test_range_sits_around_the_expected_total():
    result = points_range(eleven(), expected_total=60.0, fixture_model=FlatFixtures(), simulations=1000, scale=1.0)
    assert result["low"] < 60.0 < result["high"]
    assert result["low"] >= 0


def test_a_bigger_scale_widens_the_range():
    narrow = points_range(eleven(), 60.0, FlatFixtures(), simulations=1000, scale=1.0)
    wide = points_range(eleven(), 60.0, FlatFixtures(), simulations=1000, scale=1.5)
    assert wide["low"] < narrow["low"] and wide["high"] > narrow["high"]


def test_coverage_counts_scores_below_and_above():
    calls = [RangeCall("A", 1, expected=50, mean=50, low=40, high=60, points=points) for points in (35, 45, 50, 55, 65)]
    below, above = coverage(calls, scale=1.0)
    assert below == pytest.approx(0.2) and above == pytest.approx(0.2)


def test_fit_scale_finds_the_width_that_leaves_a_tenth_outside_each_side():
    rng = random.Random(4)
    # The simulation says plus or minus 10, but real scores spread 1.5 times wider.
    calls = []
    for _ in range(3000):
        points = 50 + rng.gauss(0, 1.5 * 10 / 1.2816)
        calls.append(RangeCall("A", 1, expected=50, mean=50, low=40, high=60, points=points))
    assert fit_scale(calls) == pytest.approx(1.5, abs=0.1)


def model_results_for(players):
    """The parts of snapshot.ModelResults that projection_range reads, for made-up players on GW15."""
    match = {"opponent": 99, "is_home": True}
    return SimpleNamespace(
        schedule={player["team"]: {15: [match]} for player in players.values()},
        rates_by_player={player_id: rates() for player_id in players},
        expected_points={player_id: {15: 4.0} for player_id in players},
        fixture_model=FlatFixtures(),
    )


def planned_for(players):
    ids = list(players)
    return {"starters": ids[:11], "bench": ids[11:], "captain": ids[0]}


def test_projection_range_counts_the_captain_twice():
    from squadsense.snapshot import projection_range

    players = {player_id: {"id": player_id, "team": player_id, "element_type": rules.MIDFIELDER} for player_id in range(1, 16)}
    result = projection_range(planned_for(players), None, players, model_results_for(players), 15)
    assert result["expected"] == pytest.approx(12 * 4.0)
    assert result["low"] < result["expected"] < result["high"]
    assert result["captain"] == 1 and result["chip"] is None and result["week"] == 15


def test_projection_range_follows_the_chip():
    from squadsense.snapshot import projection_range

    players = {player_id: {"id": player_id, "team": player_id, "element_type": rules.MIDFIELDER} for player_id in range(1, 16)}
    triple = projection_range(planned_for(players), "3xc", players, model_results_for(players), 15)
    boost = projection_range(planned_for(players), "bboost", players, model_results_for(players), 15)
    assert triple["expected"] == pytest.approx(13 * 4.0)  # captain three times
    assert boost["expected"] == pytest.approx(16 * 4.0)  # the four on the bench count too
