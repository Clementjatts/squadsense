"""Tests for the model changes of December 2026 (see docs/backtest-results.md)."""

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
