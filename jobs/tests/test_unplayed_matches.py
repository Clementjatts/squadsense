"""Tests for leaving unplayed matches out of player histories (sync.played_histories).

Once a deadline passes, FPL's element-summary lists that gameweek's
matches with 0 minutes even before they kick off. Read as they are, they
look like matches the player missed.
"""

from squadsense import model
from squadsense.model import played_histories


def row(fixture, minutes_played=90):
    """One club match row with the fields the model reads."""
    return {"fixture": fixture, "round": fixture, "minutes": minutes_played, "value": 80, "total_points": 2}


def fixture(fixture_id, finished=True, provisional=None):
    """One entry of FPL's fixtures list. `provisional` defaults to `finished`."""
    return {"id": fixture_id, "finished": finished, "finished_provisional": finished if provisional is None else provisional}


def test_drops_a_match_that_has_not_finished():
    """Gabriel's case on 6 Dec 2026: 13 starts, then a 0-minute row for a match kicking off later that day."""
    histories = {4: [row(number) for number in range(1, 14)] + [row(14, 0)]}
    fixtures = [fixture(number) for number in range(1, 14)] + [fixture(14, finished=False)]
    assert [entry["fixture"] for entry in played_histories(histories, fixtures)[4]] == list(range(1, 14))


def test_keeps_a_real_missed_match():
    """A finished match he didn't play in still counts as missed."""
    histories = {31: [row(1), row(2, 0)]}
    assert played_histories(histories, [fixture(1), fixture(2)])[31] == histories[31]


def test_keeps_a_match_finished_before_fpl_checks_it():
    """finished_provisional is set at full time; finished only after FPL's checks, hours later."""
    histories = {5: [row(1, 90)]}
    assert played_histories(histories, [fixture(1, finished=False, provisional=True)])[5] == histories[5]


def test_drops_a_match_still_being_played():
    """Half-time minutes would read as a short sub appearance, so a match in progress is left out too."""
    histories = {5: [row(1), row(2, 45)]}
    fixtures = [fixture(1), fixture(2, finished=False)]
    assert played_histories(histories, fixtures)[5] == [row(1)]


def test_unplayed_match_no_longer_lowers_the_start_chance():
    """With the unplayed row left out, a regular starter keeps a regular starter's chance."""
    rows = [row(number) for number in range(1, 14)]
    unplayed = rows + [row(14, 0)]
    fixtures = [fixture(number) for number in range(1, 14)] + [fixture(14, finished=False)]
    with_row, _ = model.fit_playing_chances(unplayed)
    without_row, _ = model.fit_playing_chances(played_histories({4: unplayed}, fixtures)[4])
    assert without_row == model.fit_playing_chances(rows)[0]
    assert without_row > with_row + 0.2
