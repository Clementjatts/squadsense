"""Tests for the top managers' nudge on xP (crowd.py, crowd_check.py) and its backtest hooks."""

import pytest

from squadsense import crowd, crowd_check, model, plan_backtest
from squadsense.fixtures import FixtureModel
from squadsense.model_check import save_model_forecast
from squadsense.storage import FileStorage

from .test_model_v7 import MATCH, MIDFIELDER, a_starter

AVERAGE = {"attack": 1.0, "concede": 1.0}


@pytest.fixture(autouse=True)
def crowd_off():
    """Every test starts and ends with the nudge off, as it ships."""
    saved = (crowd.OWNERSHIP_WEIGHT, crowd.TRANSFER_WEIGHT, crowd.OWNERSHIP_SOURCE)
    crowd.OWNERSHIP_WEIGHT = crowd.TRANSFER_WEIGHT = 0.0
    crowd.OWNERSHIP_SOURCE = "top1k"
    yield
    crowd.OWNERSHIP_WEIGHT, crowd.TRANSFER_WEIGHT, crowd.OWNERSHIP_SOURCE = saved


def week_xp(rates):
    """xP for one match against an average club."""
    return model.expected_points_for_week(MIDFIELDER, rates, [MATCH], FixtureModel({1: AVERAGE, 2: AVERAGE}))


def test_the_most_owned_player_is_plus_one_and_an_unowned_one_minus_one():
    assert crowd.relative_ownership({1: 0.9, 2: 0.45, 3: 0.0}) == {1: 1.0, 2: 0.0, 3: -1.0}


def test_transfers_are_scaled_by_the_biggest_mover_either_way():
    assert crowd.relative_transfers({1: 1000, 2: -2000, 3: 0}) == {1: 0.5, 2: -1.0, 3: 0.0}


def test_no_owners_or_movers_give_no_signal():
    assert crowd.relative_ownership({1: 0}) == {}
    assert crowd.relative_transfers({1: 0}) == {}


def test_top_ownership_reads_the_1000_tier_as_shares():
    saved = {"tiers": {"1000": {"teams": 200, "players": {"7": [150, 140, 10, 150, 150]}}}}
    assert crowd.top_ownership(saved) == {7: 0.75}
    assert crowd.top_ownership(None) == {}


def test_live_signals_count_a_player_the_top_1000_dont_own_as_minus_one():
    bootstrap = {"elements": [
        {"id": 1, "transfers_in_event": 500, "transfers_out_event": 100},
        {"id": 2, "transfers_in_event": 0, "transfers_out_event": 800},
    ]}
    saved = {"tiers": {"1000": {"teams": 10, "players": {"1": [8, 8, 0, 8, 8]}}}}
    ownership, transfers = crowd.live_signals(bootstrap, saved)
    assert ownership == {1: 1.0, 2: -1.0}
    assert transfers == {1: 0.5, 2: -1.0}


def test_live_signals_without_saved_top_managers_have_no_ownership():
    ownership, _ = crowd.live_signals({"elements": [{"id": 1, "selected_by_percent": "40.0"}]}, None)
    assert ownership == {}


def test_overall_source_reads_fpls_own_ownership():
    crowd.OWNERSHIP_SOURCE = "overall"
    ownership, _ = crowd.live_signals({"elements": [{"id": 1, "selected_by_percent": "40.0"}, {"id": 2, "selected_by_percent": "20.0"}]}, None)
    assert ownership == {1: 1.0, 2: 0.0}


def test_history_signals_use_only_the_weeks_own_deadline_numbers():
    histories = {
        1: [{"round": 4, "selected": 100, "transfers_balance": 50}, {"round": 5, "selected": 300, "transfers_balance": -60}],
        2: [{"round": 5, "selected": 150, "transfers_balance": 30}],
        3: [{"round": 4, "selected": 900, "transfers_balance": 900}],  # no match in week 5: left out
    }
    ownership, transfers = crowd.history_signals(histories, 5)
    assert ownership == {1: 1.0, 2: 0.0}
    assert transfers == {1: -1.0, 2: 0.5}


def test_the_nudge_is_off_by_default_and_leaves_rates_alone():
    rates = {1: a_starter()}
    assert model.with_crowd(rates, ({1: 1.0}, {1: 1.0})) is rates


def test_a_weight_scales_xp_by_the_signal():
    plain = week_xp(a_starter())
    crowd.OWNERSHIP_WEIGHT = 0.02
    nudged = model.with_crowd({1: a_starter()}, ({1: 1.0}, {}))[1]
    assert nudged.crowd_factor == pytest.approx(1.02)
    assert week_xp(nudged) == pytest.approx(plain * 1.02, abs=0.01)


def test_both_weights_add_up_and_a_player_without_a_signal_is_unchanged():
    crowd.OWNERSHIP_WEIGHT, crowd.TRANSFER_WEIGHT = 0.02, 0.05
    signals = ({1: -1.0}, {1: 0.5})
    assert crowd.factor(1, signals) == pytest.approx(1 - 0.02 + 0.025)
    assert crowd.factor(2, signals) == 1.0


def test_the_forecast_keeps_the_signals_and_crowd_check_takes_a_live_nudge_back_out(tmp_path):
    storage = FileStorage(tmp_path)
    crowd.TRANSFER_WEIGHT = 0.1
    save_model_forecast(storage, 17, {1: {17: 5.5}, 2: {17: 2.0}}, None, ({}, {1: 1.0, 2: 0.0}))
    storage.save_raw("week_stats/17", {"1": {"points": 6}, "2": {"points": 1}})
    storage.save_raw("top_managers/16", {"tiers": {"1000": {"teams": 4, "players": {"1": [4, 4, 0, 4, 4]}}}})
    raw_xp, (ownership, transfers), points = crowd_check.week_inputs(storage, 17)
    assert raw_xp[1] == pytest.approx(5.0)
    assert ownership == {1: 1.0, 2: -1.0}
    assert transfers == {1: 1.0, 2: 0.0}
    assert points == {1: 6, 2: 1}


def test_crowd_check_scores_each_weight():
    scores = crowd_check.week_scores({1: 5.0, 2: 3.0, 3: 0.5}, {1: 6, 2: 1, 3: 0})
    assert scores == (pytest.approx(1.5), pytest.approx(7 / 3), 6)
    text = crowd_check.report({17: ({1: 5.0, 2: 3.0}, ({1: 1.0, 2: -1.0}, {}), {1: 6, 2: 1})})
    assert "GW17" in text and "ownership    0.05" in text


def test_plan_backtest_reads_crowd_managers_from_their_names():
    _, settings = plan_backtest.manager_spec("strategy+crowd0.05")
    assert (settings.ownership_weight, settings.transfer_weight) == (0.05, 0.05)
    _, settings = plan_backtest.manager_spec("strategy+tr0.1")
    assert (settings.ownership_weight, settings.transfer_weight) == (None, 0.1)
    assert plan_backtest.manager_spec("strategy+ownabc") is None
