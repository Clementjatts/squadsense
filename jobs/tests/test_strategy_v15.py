"""Tests for the solver settings from the December 2026 review: a chip bar that drops near expiry, and bench cover."""

import pytest

from squadsense import model, rules, strategy, transfer_solver
from squadsense.squad_state import SquadState


def test_the_chip_margin_stays_whole_without_decay(monkeypatch):
    """With CHIP_MARGIN_DECAY_WEEKS None, the Wildcard needs its full margin in every week, as before."""
    monkeypatch.setattr(strategy, "CHIP_MARGIN_DECAY_WEEKS", None)
    assert strategy.chip_margin("wildcard", 19, 19) == strategy.CHIP_MARGINS["wildcard"]


def test_the_chip_margin_falls_to_zero_in_the_last_week_of_the_half(monkeypatch):
    """With decay, the margin shrinks as the chip's last week nears and is gone in that week."""
    monkeypatch.setattr(strategy, "CHIP_MARGIN_DECAY_WEEKS", 4)
    full = strategy.CHIP_MARGINS["wildcard"]
    assert strategy.chip_margin("wildcard", 15, 19) == pytest.approx(full)
    assert strategy.chip_margin("wildcard", 17, 19) == pytest.approx(full / 2)
    assert strategy.chip_margin("wildcard", 19, 19) == 0.0


def test_margin_refunds_give_back_what_the_decay_takes_off(monkeypatch):
    """The solver's refund in a week is the full margin minus that week's margin."""
    monkeypatch.setattr(strategy, "CHIP_MARGIN_DECAY_WEEKS", 4)
    refunds = strategy.margin_refunds({"wildcard": [15, 19], "3xc": [15]}, stop=19)
    assert refunds["wildcard"] == {15: pytest.approx(0.0), 19: pytest.approx(strategy.CHIP_MARGINS["wildcard"])}
    assert refunds["3xc"] == {15: 0.0}


def tiny_squad():
    """Fifteen players in FPL's shape from fifteen clubs, all priced 5.0, and the squad state that owns them."""
    shape = [rules.GOALKEEPER] * 2 + [rules.DEFENDER] * 5 + [rules.MIDFIELDER] * 5 + [rules.FORWARD] * 3
    players = {index + 1: {"id": index + 1, "element_type": position, "team": index + 1, "now_cost": 50}
               for index, position in enumerate(shape)}
    state = SquadState(team_id=1, gameweek=15, bank=0, free_transfers=1, player_ids=list(players), captain_id=1,
                       vice_captain_id=2, selling_prices={p: 50 for p in players}, purchase_prices={p: 50 for p in players})
    return players, state


def test_a_refund_lowers_the_cost_of_playing_a_chip_in_that_week():
    """The Wildcard's variable in the refunded week carries the refund in the objective."""
    players, state = tiny_squad()
    expected = {p: {19: 2.0} for p in players}
    plan = transfer_solver.PlanProblem(state, players, expected, [19], list(players), {"wildcard": [19]},
                                       keep_values={"wildcard": 5.0}, margin_refunds={"wildcard": {19: 5.0}})
    plan.add_objective()
    chip_variable = plan.chip["wildcard", 19]
    assert plan.problem.objective[chip_variable] == pytest.approx(0.0)


def test_start_bonus_is_added_to_starting_that_player():
    """A start bonus (bench cover) is worth that many points for starting him in that week."""
    players, state = tiny_squad()
    expected = {p: {15: 2.0} for p in players}
    plan = transfer_solver.PlanProblem(state, players, expected, [15], list(players), start_bonus={3: {15: 0.4}})
    plan.add_objective()
    assert plan.problem.objective[plan.starts[3, 15]] == pytest.approx(2.4)
    assert plan.problem.objective[plan.starts[4, 15]] == pytest.approx(2.0)


def rates_with_chance(chance_60):
    """Player rates where only the playing chances matter."""
    return model.PlayerRates(xg_per_90=0, xa_per_90=0, bonus_per_90=0, saves_per_90=0, defensive_contribution_rate=0,
                             chance_60_minutes=chance_60, chance_under_60=0.0, recent_points_per_match=0,
                             fit_chance_60=chance_60, fit_chance_under_60=0.0)


def test_bench_cover_is_his_miss_chance_times_the_first_subs_xp():
    """A defender with a 70% chance to play earns 30% of the first outfield sub's xP; a keeper is covered by the backup keeper."""
    players, state = tiny_squad()
    expected = {p: {15: 4.0} for p in players}
    expected[2][15] = 1.0  # backup keeper
    expected[15][15] = 2.5  # third forward, best outfield sub
    expected[14][15] = 2.0
    expected[12][15] = 1.5
    rates = {p: rates_with_chance(1.0) for p in players}
    rates[3] = rates_with_chance(0.7)
    rates[1] = rates_with_chance(0.9)
    cover = strategy.autosub_cover(state, players, expected, rates, [15])
    assert cover[3][15] == pytest.approx(0.3 * 2.5)
    assert cover[1][15] == pytest.approx(0.1 * 1.0)
    assert cover[4][15] == pytest.approx(0.0)


def test_a_chip_below_its_bar_says_what_it_would_add():
    """A Wildcard worth 3.5 xP that doesn't clear its bar says so, rather than claiming it adds nothing."""
    from squadsense.chips import ChipValue, card_reason
    values = {"wildcard": {15: ChipValue(3.5, ""), 16: ChipValue(2.0, "")}}
    decision = {"action": "none", "week": None, "gain": None, "closeCall": False, "keepValue": 5.0, "laterWeek": None, "laterGain": None}
    reason = card_reason("wildcard", decision, values, "plan")
    assert "GW15" in reason and "+3.5" in reason and "5.0" in reason


def test_a_chip_with_no_value_left_still_says_it_adds_nothing():
    """With no week worth anything, the old sentence stays."""
    from squadsense.chips import ChipValue, card_reason
    values = {"wildcard": {15: ChipValue(0.0, "")}}
    decision = {"action": "none", "week": None, "gain": None, "closeCall": False, "keepValue": 5.0, "laterWeek": None, "laterGain": None}
    assert card_reason("wildcard", decision, values, "plan") == "No week left in this half where it adds points to your squad."


def test_no_extra_free_transfer_after_a_free_hit_week():
    """A Free Hit keeps the banked transfer but adds none, so a 1-transfer bank is still 1 the week after."""
    players, state = tiny_squad()
    expected = {p: {15: 2.0, 16: 2.0} for p in players}
    free_hit_best = {15: {"points": 40.0, "squad": list(players), "captain": 1}}
    plan = transfer_solver.PlanProblem(state, players, expected, [15, 16], list(players), {"freehit": [15]},
                                       free_hit_best=free_hit_best)
    plan.problem += plan.chip["freehit", 15] == 1
    plan.solve(seconds=20)
    assert plan.free[16].value() == pytest.approx(1)
