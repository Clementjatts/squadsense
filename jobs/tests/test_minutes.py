"""Tests for the minutes predictor (minutes.py) and its place in the xP model."""

from squadsense import minutes, model


def match(minutes_played=90, value=60):
    """One club match row with only what the minutes predictor reads."""
    return {"minutes": minutes_played, "value": value}


def test_features_of_a_regular_starter():
    """Ten full games: every start share is 1 and nothing was missed."""
    features = minutes.minutes_features([match() for _ in range(10)])
    assert features["start_share"] == 1.0
    assert features["sub_share"] == 0.0
    assert features["started_last"] == 1.0
    assert features["missed_run"] == 0.0
    assert features["minutes_when_starting"] == 1.0
    assert features["price"] == 6.0


def test_recent_matches_count_more_in_the_start_share():
    """Started the last two of four: his share is over a half, because recent matches weigh more."""
    features = minutes.minutes_features([match(0), match(0), match(90), match(90)])
    assert 0.5 < features["start_share"] < 1.0


def test_missed_run_counts_the_zeros_at_the_end():
    """Two blanks after a start give a run of 2, read as 2 / MISSED_RUN_CAP."""
    features = minutes.minutes_features([match(90), match(0), match(0)])
    assert features["missed_run"] == 2 / minutes.MISSED_RUN_CAP


def test_missed_run_stops_at_the_cap():
    """A long injury reads the same as MISSED_RUN_CAP missed matches."""
    features = minutes.minutes_features([match(90)] + [match(0)] * 9)
    assert features["missed_run"] == 1.0


def test_a_player_who_never_started_uses_the_usual_minutes():
    """With no starts there's no own average, so it falls back to the usual starting minutes."""
    features = minutes.minutes_features([match(20), match(15)])
    assert features["minutes_when_starting"] == model.MINUTES_WHEN_STARTING / 90


def test_regular_starter_is_likely_but_not_certain():
    """The fitted model gives a regular starter a high chance of 60 minutes, short of 100%."""
    full, short = minutes.fitted_playing_chances([match() for _ in range(10)])
    assert 0.8 < full < 1.0
    assert short < 0.1


def test_a_dropped_player_is_less_likely_than_a_regular():
    """Benched for the last three after starting before: a lower chance than a regular starter."""
    regular, _ = minutes.fitted_playing_chances([match() for _ in range(10)])
    dropped, _ = minutes.fitted_playing_chances([match()] * 7 + [match(0)] * 3)
    assert dropped < regular - 0.3


def test_a_super_sub_is_likely_to_come_on():
    """Five sub appearances in a row: a short appearance is likelier than a start."""
    full, short = minutes.fitted_playing_chances([match(20) for _ in range(5)])
    assert short > full


def test_model_uses_the_fitted_chances_by_default(monkeypatch):
    """MINUTES_MODEL "fitted" sends the playing chances through minutes.py."""
    monkeypatch.setattr(model, "MINUTES_MODEL", "fitted")
    rows = [match() for _ in range(10)]
    assert model.fit_playing_chances(rows) == minutes.fitted_playing_chances(rows)


def test_flat_model_keeps_the_old_share(monkeypatch):
    """MINUTES_MODEL "flat" is the share of the last five times FIT_PLAY_FACTOR, as before."""
    monkeypatch.setattr(model, "MINUTES_MODEL", "flat")
    full, short = model.fit_playing_chances([match() for _ in range(5)])
    assert full == model.FIT_PLAY_FACTOR and short == 0


def test_new_signing_keeps_the_squad_player_guess(monkeypatch):
    """No history at all: both models assume a squad player."""
    for name in ("fitted", "flat"):
        monkeypatch.setattr(model, "MINUTES_MODEL", name)
        assert model.fit_playing_chances([]) == (0.5, 0.2)


def test_status_record_keeps_only_flagged_players():
    """Available players are left out; the rest keep status, chance and news for later learning."""
    bootstrap = {"elements": [
        {"id": 1, "status": "a", "chance_of_playing_next_round": None, "news": ""},
        {"id": 2, "status": "i", "chance_of_playing_next_round": 0, "news": "Hamstring - Expected back 20 Dec"},
        {"id": 3, "status": "d", "chance_of_playing_next_round": 75, "news": "Knock"},
    ]}
    assert minutes.status_record(bootstrap) == {"2": ["i", 0, "Hamstring - Expected back 20 Dec"], "3": ["d", 75, "Knock"]}


def test_sync_saves_the_status_record_for_the_coming_gameweek(tmp_path):
    """download_shared saves player_status/{next gameweek}, so later runs before the deadline overwrite it."""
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
    assert storage.load_raw(f"player_status/{upcoming}") == minutes.status_record(sample["bootstrap-static/"])
