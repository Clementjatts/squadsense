"""Tests for the model v7 settings from the December 2026 review (see docs/backtest-results.md)."""

from dataclasses import replace

from squadsense import model
from squadsense.fixtures import FixtureModel

from .test_model_v3 import history_row

AVERAGE = {"attack": 1.0, "concede": 1.0}
MIDFIELDER = {"id": 1, "element_type": 3, "team": 1, "chance_of_playing_next_round": None, "news": "", "status": "a"}
MATCH = {"opponent": 2, "is_home": True}


def a_starter(**changes):
    """Rates for a regular starting midfielder, with any field changed."""
    rates = model.PlayerRates(
        xg_per_90=0.4, xa_per_90=0.2, bonus_per_90=0.3, saves_per_90=0.0, defensive_contribution_rate=0.2,
        chance_60_minutes=0.9, chance_under_60=0.05, recent_points_per_match=0.0,
    )
    return replace(rates, **changes)


def match_points(rates):
    """His xP for one match against an average club, ignoring recent real points."""
    fixture_model = FixtureModel({1: AVERAGE, 2: AVERAGE})
    return model.expected_points_for_match(3, 1, rates, MATCH, fixture_model)


def test_a_player_subbed_off_early_expects_fewer_points_than_a_ninety_minute_one():
    """Attacking output follows the minutes he plays when he starts, not a flat 85."""
    assert match_points(a_starter(minutes_when_starting=68)) < match_points(a_starter(minutes_when_starting=90))


def test_usual_minutes_follow_his_own_starts_when_the_split_is_on(monkeypatch):
    """With MINUTES_SPLIT, a winger always taken off at 68 is given close to 68 minutes when he starts."""
    monkeypatch.setattr(model, "MINUTES_SPLIT", True)
    rates = model.player_rates(MIDFIELDER, [history_row(minutes=68) for _ in range(10)])
    assert 68 <= rates.minutes_when_starting < 75


def test_usual_minutes_lean_on_the_flat_figure_with_few_starts(monkeypatch):
    """One short start moves him only part of the way from MINUTES_WHEN_STARTING."""
    monkeypatch.setattr(model, "MINUTES_SPLIT", True)
    rates = model.player_rates(MIDFIELDER, [history_row(minutes=0), history_row(minutes=62)])
    assert 62 < rates.minutes_when_starting < model.MINUTES_WHEN_STARTING


def test_the_split_off_keeps_the_flat_minutes(monkeypatch):
    """With MINUTES_SPLIT off, every starter keeps MINUTES_WHEN_STARTING, as before."""
    monkeypatch.setattr(model, "MINUTES_SPLIT", False)
    rates = model.player_rates(MIDFIELDER, [history_row(minutes=68) for _ in range(10)])
    assert rates.minutes_when_starting == model.MINUTES_WHEN_STARTING
    assert rates.minutes_when_subbed == model.MINUTES_WHEN_SUBBED_ON


def test_fewer_minutes_lower_the_defensive_contribution_chance(monkeypatch):
    """A defender taken off at 65 has less time to reach the target than the flat 85 minutes gave him."""
    defender = {**MIDFIELDER, "element_type": 2}
    rows = [history_row(minutes=65, defensive_contribution=8) for _ in range(10)]
    monkeypatch.setattr(model, "MINUTES_SPLIT", False)
    flat = model.player_rates(defender, rows)
    monkeypatch.setattr(model, "MINUTES_SPLIT", True)
    split = model.player_rates(defender, rows)
    assert split.defensive_contribution_rate < flat.defensive_contribution_rate


def test_a_first_choice_penalty_taker_gets_more_xg(monkeypatch):
    """With SET_PIECE_ROLES, FPL's first-choice penalty taker starts from a higher xG than a team-mate with the same record."""
    monkeypatch.setattr(model, "SET_PIECE_ROLES", True)
    rows = [history_row(expected_goals="0.3") for _ in range(6)]
    taker = model.player_rates({**MIDFIELDER, "penalties_order": 1}, rows)
    other = model.player_rates({**MIDFIELDER, "penalties_order": 2}, rows)
    assert taker.xg_per_90 > other.xg_per_90


def test_a_first_choice_corner_taker_gets_more_xa(monkeypatch):
    """With SET_PIECE_ROLES, the first-choice corner taker starts from a higher xA."""
    monkeypatch.setattr(model, "SET_PIECE_ROLES", True)
    rows = [history_row(expected_assists="0.1") for _ in range(6)]
    taker = model.player_rates({**MIDFIELDER, "corners_and_indirect_freekicks_order": 1}, rows)
    other = model.player_rates(MIDFIELDER, rows)
    assert taker.xa_per_90 > other.xa_per_90


def test_set_piece_roles_off_ignore_the_orders(monkeypatch):
    """With SET_PIECE_ROLES off, taking penalties changes nothing, as before."""
    monkeypatch.setattr(model, "SET_PIECE_ROLES", False)
    rows = [history_row(expected_goals="0.3") for _ in range(6)]
    taker = model.player_rates({**MIDFIELDER, "penalties_order": 1, "direct_freekicks_order": 1}, rows)
    other = model.player_rates(MIDFIELDER, rows)
    assert taker.xg_per_90 == other.xg_per_90


def test_this_seasons_backtest_players_keep_their_set_piece_orders():
    """The backtest's current season carries FPL's set-piece orders, so SET_PIECE_ROLES can be scored."""
    from squadsense.past_seasons import current_season
    bootstrap = {"teams": [], "elements": [{"id": 7, "web_name": "Taker", "element_type": 3, "penalties_order": 1,
                                            "corners_and_indirect_freekicks_order": None, "direct_freekicks_order": 2}]}
    season = current_season(bootstrap, [], {})
    assert season.players[7]["penalties_order"] == 1 and season.players[7]["direct_freekicks_order"] == 2


def test_set_piece_record_lists_only_players_with_an_order():
    """The weekly record keeps each listed taker's three orders and skips everyone else."""
    bootstrap = {"elements": [
        {"id": 1, "penalties_order": 1, "corners_and_indirect_freekicks_order": None, "direct_freekicks_order": 2},
        {"id": 2, "penalties_order": None, "corners_and_indirect_freekicks_order": None, "direct_freekicks_order": None},
    ]}
    assert model.set_piece_record(bootstrap) == {"1": [1, None, 2]}


def test_sync_saves_the_set_piece_record_for_the_coming_gameweek(tmp_path):
    """download_shared saves set_pieces/{next gameweek}, so SET_PIECE_ROLES can later be scored week by week."""
    from datetime import datetime, timezone
    from squadsense.storage import FileStorage
    from squadsense.sync import download_shared
    from tests.sample_data import build_sample

    sample = build_sample()

    class Client:
        """Returns the sample's bootstrap and fixtures."""

        def bootstrap(self):
            return sample["bootstrap-static/"]

        def fixtures(self):
            return sample["fixtures/"]

    storage = FileStorage(tmp_path)
    download_shared(Client(), storage, datetime(2026, 12, 5, 9, tzinfo=timezone.utc))
    upcoming = next(event["id"] for event in sample["bootstrap-static/"]["events"] if event["is_next"])
    assert storage.load_raw(f"set_pieces/{upcoming}") == model.set_piece_record(sample["bootstrap-static/"])
