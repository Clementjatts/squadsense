"""Tests for the model changes of December 2026 (see docs/backtest-results.md)."""

import math

from squadsense import fixtures, model
from squadsense.fixtures import HOME_BOOST, FixtureModel

AVERAGE = {"attack": 1.0, "concede": 1.0}


def test_attack_multiplier_does_not_count_his_own_club_twice(monkeypatch):
    """Against an average opponent, a strong club's striker keeps his own record (times home advantage), not 1.3 times it."""
    monkeypatch.setattr(fixtures, "OWN_CLUB_WEIGHT", 1.0)
    fixture_model = FixtureModel({1: {"attack": 1.3, "concede": 1.0}, 2: AVERAGE})
    assert abs(fixture_model.attack_multiplier(1, 2, True) - HOME_BOOST) < 1e-9


def test_attack_multiplier_still_follows_the_opponent(monkeypatch):
    """A leaky opponent still raises the multiplier."""
    monkeypatch.setattr(fixtures, "OWN_CLUB_WEIGHT", 1.0)
    fixture_model = FixtureModel({1: {"attack": 1.3, "concede": 1.0}, 2: {"attack": 1.0, "concede": 1.4}})
    assert abs(fixture_model.attack_multiplier(1, 2, True) - 1.4 * HOME_BOOST) < 1e-9


def test_weight_zero_keeps_the_old_behavior(monkeypatch):
    """OWN_CLUB_WEIGHT 0 divides by the league average, as before December 2026."""
    monkeypatch.setattr(fixtures, "OWN_CLUB_WEIGHT", 0.0)
    fixture_model = FixtureModel({1: {"attack": 1.3, "concede": 1.0}, 2: AVERAGE})
    assert abs(fixture_model.attack_multiplier(1, 2, True) - 1.3 * HOME_BOOST) < 1e-9


def history_row(minutes=90, **stats):
    """One match row in FPL's element-summary shape, with zeros for anything not given."""
    row = {"round": 1, "minutes": minutes, "total_points": 2, "expected_goals": "0", "expected_assists": "0",
           "bonus": 0, "saves": 0, "yellow_cards": 0, "red_cards": 0, "own_goals": 0,
           "penalties_missed": 0, "penalties_saved": 0, "defensive_contribution": 0}
    row.update(stats)
    return row


def test_a_card_magnet_expects_fewer_points_than_a_clean_player():
    """Yellow cards cost points, so a player booked every week is worth less."""
    player = {"id": 1, "element_type": 3, "team": 1, "chance_of_playing_next_round": None}
    clean = model.player_rates(player, [history_row() for _ in range(10)])
    booked = model.player_rates(player, [history_row(yellow_cards=1) for _ in range(10)])
    assert booked.discipline_points_per_90 < clean.discipline_points_per_90 < 0


def test_discipline_points_follow_fpl_scoring():
    """FPL's own card and own goal values replace the typed-in ones."""
    from squadsense import rules
    rules.apply_fpl_settings({"game_config": {"scoring": {"yellow_cards": -2}}})
    assert rules.POINTS_FOR_YELLOW_CARD == -2


def test_five_starts_do_not_make_a_player_certain():
    """A player who started his last five still gets FIT_PLAY_FACTOR, not 100%, to play 60+ minutes."""
    full, short = model.fit_playing_chances([history_row() for _ in range(5)])
    assert full == model.FIT_PLAY_FACTOR < 1 and short == 0


def test_later_weeks_allow_for_news_not_known_yet():
    """A fit player's chances in a later week carry LATER_WEEK_PLAY_FACTOR on top."""
    player = {"id": 1, "element_type": 3, "team": 1, "chance_of_playing_next_round": None, "news": "", "status": "a"}
    rates = model.player_rates(player, [history_row() for _ in range(5)])
    later = model.rates_for_match(player, rates, {"opponent": 2, "is_home": True, "kickoff_time": "2026-12-20T15:00:00Z"}, True)
    assert abs(later.chance_60_minutes - rates.chance_60_minutes * model.LATER_WEEK_PLAY_FACTOR) < 1e-9


def club_match_data():
    """Club 1 made 1.5 xG against strong club 3; club 2 made 1.5 xG against weak club 4."""
    teams = [{"id": team_id, "strength_overall_home": 3, "strength_overall_away": 3} for team_id in range(1, 5)]
    fixtures_list = [
        {"id": 1, "team_h": 1, "team_a": 3, "finished": True},
        {"id": 2, "team_h": 2, "team_a": 4, "finished": True},
        {"id": 3, "team_h": 3, "team_a": 4, "finished": True},
    ]
    histories = {
        10: [{"fixture": 1, "was_home": True, "expected_goals": "1.5"}],
        30: [{"fixture": 1, "was_home": False, "expected_goals": "1.0"}, {"fixture": 3, "was_home": True, "expected_goals": "3.0"}],
        20: [{"fixture": 2, "was_home": True, "expected_goals": "1.5"}],
        40: [{"fixture": 2, "was_home": False, "expected_goals": "1.0"}, {"fixture": 3, "was_home": False, "expected_goals": "0.2"}],
    }
    return teams, fixtures_list, histories


def test_opponent_adjusted_ratings_reward_xg_against_strong_defences(monkeypatch):
    """With OPPONENT_ADJUSTED, the same xG against a tighter defence earns a higher attack rating."""
    monkeypatch.setattr(fixtures, "OPPONENT_ADJUSTED", True)
    ratings = fixtures.team_ratings(*club_match_data())
    assert ratings[1]["attack"] > ratings[2]["attack"]


def test_plain_ratings_treat_every_opponent_the_same(monkeypatch):
    """Without OPPONENT_ADJUSTED, the same xG gives the same attack rating."""
    monkeypatch.setattr(fixtures, "OPPONENT_ADJUSTED", False)
    ratings = fixtures.team_ratings(*club_match_data())
    assert abs(ratings[1]["attack"] - ratings[2]["attack"]) < 1e-9


def test_own_data_share_grows_with_minutes():
    """A player with more of his own minutes leans less on the position starting point."""
    player = {"id": 1, "element_type": 4, "team": 1, "chance_of_playing_next_round": None}
    few = model.player_rates(player, [history_row() for _ in range(2)])
    many = model.player_rates(player, [history_row() for _ in range(15)])
    assert 0 < few.own_data_share < many.own_data_share < 1


def test_defensive_actions_turn_into_a_chance_of_reaching_the_target():
    """A defender averaging 12 actions a game is likelier to reach 10 than one averaging 6."""
    busy = model.defensive_contribution_rate(2, [history_row(defensive_contribution=12) for _ in range(10)])
    quiet = model.defensive_contribution_rate(2, [history_row(defensive_contribution=6) for _ in range(10)])
    assert 0 < quiet < busy < 1


def test_no_defensive_contribution_points_before_they_existed():
    """Rows without the field (seasons before 2025/26) give no chance at all."""
    rows = [{key: value for key, value in history_row().items() if key != "defensive_contribution"} for _ in range(5)]
    assert model.defensive_contribution_rate(2, rows) == 0.0


def test_poisson_at_least_matches_a_hand_count():
    """P(count >= 2) for an average of 1 is 1 - e^-1 - e^-1."""
    assert abs(model.poisson_at_least(1.0, 2) - (1 - 2 * math.exp(-1))) < 1e-12


def test_bonus_grows_with_a_kinder_fixture(monkeypatch):
    """A forward's bonus follows how many goals his club should score in this match."""
    monkeypatch.setattr(model, "BONUS_FIXTURE_POWER", 1.0)
    fixture_model = FixtureModel({1: AVERAGE, 2: {"attack": 1.0, "concede": 1.5}, 3: {"attack": 1.0, "concede": 0.7}})
    easy = model.bonus_fixture_factor(4, 1, {"opponent": 2}, fixture_model, fixture_model.attack_multiplier(1, 2, True), 1.4)
    hard = model.bonus_fixture_factor(4, 1, {"opponent": 3}, fixture_model, fixture_model.attack_multiplier(1, 3, True), 1.4)
    assert easy > 1 > hard


def test_a_defenders_bonus_follows_the_clean_sheet_chance(monkeypatch):
    """Facing fewer expected goals than usual raises a defender's bonus."""
    monkeypatch.setattr(model, "BONUS_FIXTURE_POWER", 1.0)
    fixture_model = FixtureModel({1: AVERAGE, 2: AVERAGE})
    assert model.bonus_fixture_factor(2, 1, {"opponent": 2}, fixture_model, 1.0, 0.8) > 1


def test_save_points_round_down_per_three_saves():
    """Two saves on average earn well under 2/3 of a point, because 1 or 2 saves earn nothing."""
    assert model.save_points_for(2.0) < 2.0 / 3
    assert model.save_points_for(0.0) == 0.0


def test_a_keeper_expects_more_saves_against_a_stronger_attack():
    """Facing more expected goals than usual makes a keeper busier."""
    fixture_model = FixtureModel({1: AVERAGE, 2: AVERAGE})
    assert model.saves_fixture_factor(1, fixture_model, 2.0) > 1 > model.saves_fixture_factor(1, fixture_model, 1.0)
