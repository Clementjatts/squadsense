"""Tests for our own price predictor: the saved history, the estimate and the backtest."""

from datetime import datetime, timedelta, timezone

import pytest

from squadsense import price_backtest, price_forecast
from squadsense.storage import FileStorage, price_snapshot_row

UTC = timezone.utc


def bootstrap_player(progress="50.0", locked=None, cost=60):
    """One bootstrap element with FPL's price predictor fields."""
    return {
        "id": 7, "now_cost": cost, "transfers_in_event": 900, "transfers_out_event": 100, "selected_by_percent": "12.3",
        "price_change_percent": progress, "price_change_hourly_rate": 4, "price_change_locked_until": locked,
        "price_change_projections": [
            {"offset": 1, "projected_percent": "70.0", "likelihood": 3},
            {"offset": 0, "projected_percent": "60.0", "likelihood": 3},
        ],
    }


def history(start, progresses, cost=60, player_id=7, step_hours=2, locked=False):
    """Rows for one player, one every `step_hours` from `start`, with the given progress figures."""
    return [
        {"taken_at": start + timedelta(hours=step_hours * index), "player_id": player_id, "now_cost": cost,
         "progress": progress, "locked": locked}
        for index, progress in enumerate(progresses)
    ]


# --- Task 1: keeping the progress history ---

def test_snapshot_row_keeps_progress_and_projections():
    taken_at = datetime(2026, 12, 5, 12, tzinfo=UTC)
    row = price_snapshot_row(bootstrap_player(), taken_at)
    assert row["progress"] == 50.0
    assert row["hourly_rate"] == 4
    assert row["projections"] == [[0, 60.0, 3], [1, 70.0, 3]]  # sorted by offset
    assert row["locked"] is False
    assert row["taken_at"] == taken_at


def test_snapshot_row_marks_a_locked_price():
    row = price_snapshot_row(bootstrap_player(locked="2026-12-06T00:00:00Z"), datetime(2026, 12, 5, tzinfo=UTC))
    assert row["locked"] is True


def test_file_storage_round_trips_price_history(tmp_path):
    storage = FileStorage(tmp_path)
    storage.save_price_snapshot([bootstrap_player()])
    since = datetime.now(UTC) - timedelta(hours=1)
    rows = storage.load_price_history(since)
    assert len(rows) == 1
    assert rows[0]["progress"] == 50.0 and rows[0]["taken_at"].tzinfo is not None
    assert storage.load_price_history(datetime.now(UTC) + timedelta(hours=1)) == []


def test_file_storage_reads_old_rows_without_progress(tmp_path):
    (tmp_path / "price_snapshots.jsonl").write_text(
        '{"taken_at": "2026-12-01T10:00:00+00:00", "player_id": 7, "now_cost": 60, "transfers_in_event": 1, '
        '"transfers_out_event": 0, "selected_by_percent": "1.0"}\n'
    )
    rows = FileStorage(tmp_path).load_price_history(datetime(2026, 11, 30, tzinfo=UTC))
    assert rows[0]["progress"] is None


# --- Task 2: the estimate ---

def test_rows_before_a_price_change_are_dropped():
    start = datetime(2026, 12, 5, 8, tzinfo=UTC)
    rows = history(start, [90, 99], cost=60) + history(start + timedelta(hours=4), [2, 5, 8], cost=61)
    kept = price_forecast.series_since_last_change(rows)
    assert [row["progress"] for row in kept] == [2, 5, 8]


def test_speed_is_percent_per_hour_over_the_window():
    start = datetime(2026, 12, 5, 0, tzinfo=UTC)
    rows = history(start, [10, 20, 30, 40])  # +10 every 2 hours
    assert price_forecast.progress_speed(rows, start + timedelta(hours=6)) == pytest.approx(5.0)


def test_speed_ignores_rows_older_than_the_window():
    start = datetime(2026, 12, 4, 0, tzinfo=UTC)
    old = history(start, [0, 50, 100], step_hours=1)  # fast, but more than 24 hours ago
    recent = history(start + timedelta(hours=30), [60, 62, 64, 66])  # +1 an hour
    assert price_forecast.progress_speed(old + recent, start + timedelta(hours=36)) == pytest.approx(1.0)


def test_speed_needs_three_rows():
    start = datetime(2026, 12, 5, 0, tzinfo=UTC)
    assert price_forecast.progress_speed(history(start, [10, 20]), start + timedelta(hours=2)) is None


def test_crossing_before_midnight_is_tonight():
    now = datetime(2026, 12, 5, 18, tzinfo=UTC)  # 18:00 UK, 6 hours to 00:00
    nights = price_forecast.nights_to_cross(97.0, 1.0, now, 100)  # 3 hours away
    assert nights == pytest.approx(0.5)


def test_crossing_after_midnight_counts_extra_nights():
    now = datetime(2026, 12, 5, 18, tzinfo=UTC)
    nights = price_forecast.nights_to_cross(70.0, 1.0, now, 100)  # 30 hours away: 6 tonight, 24 more
    assert nights == pytest.approx(2.0)


def test_moving_away_from_the_target_never_crosses():
    now = datetime(2026, 12, 5, 18, tzinfo=UTC)
    assert price_forecast.nights_to_cross(70.0, -1.0, now, 100) is None
    assert price_forecast.nights_to_cross(70.0, 0.0, now, 100) is None


def test_already_past_the_target_is_tonight_at_once():
    now = datetime(2026, 12, 5, 18, tzinfo=UTC)
    assert price_forecast.nights_to_cross(101.7, 0.0, now, 100) == 0.0
    assert price_forecast.nights_to_cross(-101.7, 0.0, now, -100) == 0.0


def test_midnight_is_uk_time_in_summer():
    now = datetime(2027, 4, 10, 21, tzinfo=UTC)  # 22:00 UK (summer time), 2 hours to 00:00 UK
    assert price_forecast.nights_to_cross(98.0, 1.0, now, 100) == pytest.approx(1.0)


def test_chance_grows_with_more_nights_allowed():
    curve = {"slope": 2.5, "bias": 0.0}
    chances = [price_forecast.chance_within(1.6, k, curve) for k in (1, 2, 3)]
    assert chances[0] < chances[1] < chances[2]
    assert price_forecast.chance_within(None, 2, curve) == 0.0


def test_chance_is_zero_for_a_very_slow_mover():
    assert price_forecast.chance_within(5000.0, 3, price_forecast.CURVE) == 0.0


def test_player_forecast_for_a_riser():
    start = datetime(2026, 12, 5, 6, tzinfo=UTC)
    rows = history(start, [60, 64, 68, 72, 76, 80])  # +2 an hour, 80 at 16:00
    forecast = price_forecast.player_forecast(rows, start + timedelta(hours=10), price_forecast.CURVE)
    assert forecast["direction"] == 1
    assert forecast["nights"] == pytest.approx(1.0 + (10 - 8) / 24, abs=0.01)  # 10 hours away, 8 to 00:00 (rounded)
    assert forecast["fall"] == [0.0, 0.0, 0.0]
    assert forecast["rise"][0] < forecast["rise"][1] < forecast["rise"][2]


def test_player_forecast_none_when_locked_or_short():
    start = datetime(2026, 12, 5, 6, tzinfo=UTC)
    now = start + timedelta(hours=10)
    assert price_forecast.player_forecast(history(start, [60, 64, 68], locked=True), now, price_forecast.CURVE) is None
    assert price_forecast.player_forecast(history(start, [60, 64]), now, price_forecast.CURVE) is None
    assert price_forecast.player_forecast(history(start, [None, None, None]), now, price_forecast.CURVE) is None


def test_build_forecasts_keys_by_player_id():
    start = datetime(2026, 12, 5, 6, tzinfo=UTC)
    rows = history(start, [60, 64, 68, 72]) + history(start, [-50, -55, -60, -65], player_id=9)
    forecasts = price_forecast.build_forecasts(rows, start + timedelta(hours=6))
    assert set(forecasts) == {"7", "9"}
    assert forecasts["9"]["direction"] == -1 and forecasts["9"]["rise"] == [0.0, 0.0, 0.0]


def test_history_days_counts_uk_days_with_progress():
    start = datetime(2026, 12, 3, 12, tzinfo=UTC)
    rows = history(start, [1, 2, 3], step_hours=24) + history(start, [None], player_id=9, step_hours=24)
    assert price_forecast.history_days(rows) == 3


# --- Task 3: the backtest ---

def made_up_history(nights, now_cost_rises_on=()):
    """Two players over `nights` UK days, a run at 10:00, 16:00 and 23:30 each day.

    Player 7 climbs 20% a day and rises (price +1, progress back to 0) on
    the days in `now_cost_rises_on`. Player 9 sits still at 10%.
    """
    rows, cost, progress = [], 60, 0.0
    for day in range(nights):
        date = datetime(2026, 12, 1, tzinfo=UTC) + timedelta(days=day)
        if day in now_cost_rises_on:
            cost, progress = cost + 1, 0.0
        for hour in (10, 16, 23.5):
            progress += 20 / 3
            taken_at = date + timedelta(hours=hour)
            rows.append({"taken_at": taken_at, "player_id": 7, "now_cost": cost, "progress": progress, "locked": False,
                         "projections": [[0, progress + 5, 3]]})
            rows.append({"taken_at": taken_at, "player_id": 9, "now_cost": 50, "progress": 10.0, "locked": False,
                         "projections": [[0, 10.0, 1]]})
    return rows


def test_outcomes_look_up_to_three_nights_ahead():
    rows = made_up_history(6, now_cost_rises_on=(3,))
    outcomes = price_backtest.outcomes(rows)
    # Day 1's prices are compared with days 2, 3 and 4: the rise first shows on day 3.
    assert outcomes["2026-12-02"]["7"] == {"rise": [False, True, True], "fall": [False, False, False]}
    assert outcomes["2026-12-02"]["9"]["rise"] == [False, False, False]
    assert "2026-12-06" not in outcomes  # no later day to compare with


def test_rolling_scores_only_fit_on_earlier_nights(monkeypatch):
    rows = made_up_history(14, now_cost_rises_on=(5, 10))
    seen = []
    real_fit = price_backtest.fit_curve

    def recording_fit(samples):
        seen.append(max(sample["day"] for sample in samples))
        return real_fit(samples)

    monkeypatch.setattr(price_backtest, "fit_curve", recording_fit)
    report = price_backtest.rolling_scores(rows, first=7)
    scored_days = [night["day"] for night in report["nights"]]
    assert scored_days and len(seen) == len(scored_days) + 1  # one per scored night, then one on every night
    for latest_fitted, scored in zip(seen, scored_days):
        assert latest_fitted < scored


def test_backtest_says_how_many_nights_it_still_needs():
    rows = made_up_history(4)
    text = price_backtest.report_text(price_backtest.rolling_scores(rows, first=7))
    assert "more night" in text


def test_backtest_report_compares_with_fpl_bands():
    rows = made_up_history(16, now_cost_rises_on=(5, 10, 15))
    text = price_backtest.report_text(price_backtest.rolling_scores(rows, first=7))
    assert "ours" in text and "FPL band" in text


# --- Task 4: Price Watch ---

def price_watch_bootstrap():
    """A tiny bootstrap with one moving player and one still one."""
    moving = bootstrap_player()
    still = {**bootstrap_player(progress="0.0"), "id": 9, "price_change_projections": []}
    for player, name in ((moving, "Mover"), (still, "Still")):
        player.update({"web_name": name, "team": 1, "element_type": 3, "cost_change_event": 0})
    return {"elements": [moving, still], "teams": [{"id": 1, "short_name": "ARS"}]}


def test_price_watch_rows_carry_our_forecast():
    from squadsense.price_watch import build_price_watch

    forecast = {"nights": 1.4, "direction": 1, "rise": [0.3, 0.8, 0.95], "fall": [0.0, 0.0, 0.0]}
    record = {"madeAt": "2026-12-05T22:15:00+00:00", "historyDays": 8, "live": False, "players": {"7": forecast}}
    watch = build_price_watch(price_watch_bootstrap(), {9}, {3: "MID"}, record)
    rows = {row["id"]: row for row in watch["players"]}
    assert rows[7]["forecast"] == forecast
    assert rows[9]["forecast"] is None
    assert watch["forecast"] == {"ready": True, "live": False, "historyDays": 8, "madeAt": "2026-12-05T22:15:00+00:00"}


def test_price_watch_forecast_waits_for_a_week_of_history():
    from squadsense.price_watch import build_price_watch

    record = {"madeAt": "2026-12-05T22:15:00+00:00", "historyDays": 6, "live": False, "players": {}}
    assert build_price_watch(price_watch_bootstrap(), set(), {3: "MID"}, record)["forecast"]["ready"] is False
    assert build_price_watch(price_watch_bootstrap(), set(), {3: "MID"})["forecast"] is None


def test_sync_saves_the_forecast_from_saved_rows(tmp_path):
    from squadsense.sync import save_price_forecast

    storage = FileStorage(tmp_path)
    storage.save_price_snapshot([bootstrap_player()])
    save_price_forecast(storage, datetime.now(UTC))
    record = storage.load_raw("price_forecast")
    assert record["historyDays"] == 1 and record["live"] is False
    assert record["players"] == {}  # one row isn't enough to measure speed


# --- Task 5: alerts and plan notes behind the switch ---

def watch_with_forecast(live, rise_two_nights=0.8, likelihood=3):
    """A Price Watch block with one row (player 7) and our forecast's summary."""
    row = {"id": 7, "name": "Mover", "price": 60, "likelihood": likelihood, "lockedUntil": None,
           "forecast": {"nights": 1.5, "direction": 1, "rise": [0.3, rise_two_nights, 0.9], "fall": [0.0, 0.0, 0.0]}}
    return {"players": [row], "forecast": {"ready": True, "live": live, "historyDays": 30, "madeAt": "x"}}


def test_watch_soon_alert_only_when_live():
    from squadsense.alerts import watch_soon_alert

    snapshot = {"squad": [1, 2], "priceWatch": watch_with_forecast(live=False)}
    assert watch_soon_alert(snapshot, [7]) == []
    snapshot["priceWatch"] = watch_with_forecast(live=True)
    [alert] = watch_soon_alert(snapshot, [7])
    assert alert.keys == ["watch-soon-7-60"]
    assert "Mover (80%)" in alert.body


def test_watch_soon_alert_skips_owned_weak_and_tonight():
    from squadsense.alerts import watch_soon_alert

    assert watch_soon_alert({"squad": [7], "priceWatch": watch_with_forecast(live=True)}, [7]) == []
    assert watch_soon_alert({"squad": [], "priceWatch": watch_with_forecast(live=True, rise_two_nights=0.6)}, [7]) == []
    assert watch_soon_alert({"squad": [], "priceWatch": watch_with_forecast(live=True, likelihood=5)}, [7]) == []


def test_plan_buys_get_an_early_note_only_when_live():
    from squadsense.price_watch import add_forecast_notes

    def plan():
        return {"weeks": [{"moves": [{"in": 7, "out": 3, "priceNote": None}]}, {"moves": [{"in": 7, "out": 4}]}]}

    off = plan()
    add_forecast_notes(off, watch_with_forecast(live=False))
    assert off["weeks"][0]["moves"][0]["priceNote"] is None
    on = plan()
    add_forecast_notes(on, watch_with_forecast(live=True))
    assert on["weeks"][0]["moves"][0]["priceNote"] == "buy early: likely to rise £0.1m within 2 nights"
    assert "priceNote" not in on["weeks"][1]["moves"][0]  # later weeks untouched
    kept = plan()
    kept["weeks"][0]["moves"][0]["priceNote"] = "buy now: likely to rise £0.1m tonight"
    add_forecast_notes(kept, watch_with_forecast(live=True))
    assert kept["weeks"][0]["moves"][0]["priceNote"] == "buy now: likely to rise £0.1m tonight"
    add_forecast_notes(None, watch_with_forecast(live=True))  # no plan: nothing to do
