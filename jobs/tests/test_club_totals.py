"""Tests for scaling each club's playing chances to its usual totals (model.apply_club_totals)."""

import pytest

from squadsense import model, rules


def player(player_id, position=rules.DEFENDER, team=1):
    """An FPL player record with what the club totals read."""
    return {"id": player_id, "team": team, "element_type": position}


def row(fixture, minutes_played):
    """One club match row."""
    return {"fixture": fixture, "round": fixture, "minutes": minutes_played}


def rates(fit_60, fit_short=0.1, availability=1.0):
    """PlayerRates with only the playing chances set."""
    return model.PlayerRates(
        xg_per_90=0, xa_per_90=0, bonus_per_90=0, saves_per_90=0, defensive_contribution_rate=0,
        chance_60_minutes=fit_60 * availability, chance_under_60=fit_short * availability, recent_points_per_match=0,
        fit_chance_60=fit_60, fit_chance_under_60=fit_short,
    )


def rotating_club(matches=6):
    """Five centre-backs for four places: each sits out one match in five, and ten others fill out the rows."""
    defenders = [player(number) for number in range(1, 6)]
    others = [player(number, rules.MIDFIELDER) for number in range(6, 16)]
    histories = {
        number: [row(fixture, 0 if (fixture + number) % 5 == 0 else 90) for fixture in range(1, matches + 1)]
        for number in range(1, 6)
    }
    histories.update({other["id"]: [row(fixture, 90) for fixture in range(1, matches + 1)] for other in others})
    return defenders + others, histories


def test_counts_full_games_per_position_per_match():
    """Four of five defenders play each match, so the club usually fields 4."""
    players, histories = rotating_club()
    assert model.club_full_game_counts(players, histories)[(1, rules.DEFENDER)] == 4


def test_leaves_out_a_new_signings_old_club_matches():
    """One row for a match nobody else at the club has is his old club's match, not this club's."""
    players, histories = rotating_club()
    players.append(player(99))
    histories[99] = [row(500, 90)]
    assert model.club_full_game_counts(players, histories)[(1, rules.DEFENDER)] == 4


def test_scales_rotating_players_up_to_the_club_total(monkeypatch):
    """Five defenders on 60% add up to 3; scaled, they add up to the 4 the club fields."""
    monkeypatch.setattr(model, "CLUB_START_TOTALS", True)
    players, histories = rotating_club()
    rates_by_player = {item["id"]: rates(0.6) for item in players}
    adjusted = model.apply_club_totals(players, histories, rates_by_player)
    assert sum(adjusted[number].chance_60_minutes for number in range(1, 6)) == pytest.approx(4)
    assert adjusted[1].chance_60_minutes == pytest.approx(0.8)


def test_an_injured_player_keeps_his_flag_and_frees_a_place(monkeypatch):
    """A defender flagged 0% stays at 0, and the other four share the four places."""
    monkeypatch.setattr(model, "CLUB_START_TOTALS", True)
    players, histories = rotating_club()
    rates_by_player = {item["id"]: rates(0.6) for item in players}
    rates_by_player[1] = rates(0.6, availability=0.0)
    adjusted = model.apply_club_totals(players, histories, rates_by_player)
    assert adjusted[1].chance_60_minutes == 0
    assert adjusted[2].chance_60_minutes == pytest.approx(model.CLUB_TOTAL_CAP)


def test_no_chance_goes_over_the_cap(monkeypatch):
    """Capped players' extra share goes to the others, and nobody passes CLUB_TOTAL_CAP."""
    monkeypatch.setattr(model, "CLUB_START_TOTALS", True)
    players, histories = rotating_club()
    rates_by_player = {item["id"]: rates(0.6) for item in players}
    rates_by_player[1] = rates(0.95)
    adjusted = model.apply_club_totals(players, histories, rates_by_player)
    assert max(adjusted[number].chance_60_minutes for number in range(1, 6)) <= model.CLUB_TOTAL_CAP


def test_short_appearance_chance_never_pushes_the_total_past_one(monkeypatch):
    """A scaled-up 60+ chance trims his shorter-appearance chance so the two add to at most 1."""
    monkeypatch.setattr(model, "CLUB_START_TOTALS", True)
    players, histories = rotating_club()
    rates_by_player = {item["id"]: rates(0.6, fit_short=0.35) for item in players}
    adjusted = model.apply_club_totals(players, histories, rates_by_player)
    assert adjusted[1].fit_chance_60 + adjusted[1].fit_chance_under_60 <= 1


def test_off_by_default_changes_nothing():
    """With CLUB_START_TOTALS off the rates come back untouched."""
    players, histories = rotating_club()
    rates_by_player = {item["id"]: rates(0.6) for item in players}
    assert model.apply_club_totals(players, histories, rates_by_player) is rates_by_player
