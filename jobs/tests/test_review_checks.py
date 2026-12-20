"""Tests for the Review page's decision checks: week stats, reasons for a
missed xP, transfers, the plan against what you did, the bench order and
the model check across every player.

Run from the jobs/ folder with:  python -m pytest tests/test_review_checks.py
"""

from squadsense import model_check, review, week_stats


def live_element(player_id, points, minutes=90, goals=0, assists=0, clean_sheets=0, bonus=0, xg="0.00", xa="0.00"):
    """One player in FPL's event/{gw}/live/ shape."""
    return {"id": player_id, "stats": {
        "total_points": points, "minutes": minutes, "goals_scored": goals, "assists": assists,
        "clean_sheets": clean_sheets, "bonus": bonus, "expected_goals": xg, "expected_assists": xa,
    }}


# Week stats ---------------------------------------------------------------------

def test_week_stats_keep_what_the_review_needs():
    live = {"elements": [live_element(7, 9, minutes=88, goals=1, bonus=2, xg="0.61", xa="0.10")]}
    assert week_stats.stats_from_live(live) == {7: {
        "points": 9, "minutes": 88, "goals": 1, "assists": 0, "cleanSheets": 0, "bonus": 2, "xg": 0.61, "xa": 0.1,
    }}


def test_week_stats_are_fetched_once_then_read_back(tmp_path):
    from squadsense.storage import FileStorage

    class Client:
        calls = 0

        def event_live(self, gameweek):
            Client.calls += 1
            return {"elements": [live_element(7, 9)]}

    storage = FileStorage(tmp_path)
    first = week_stats.load_week_stats(Client(), storage, 13)
    second = week_stats.load_week_stats(Client(), storage, 13)
    assert first == second and first[7]["points"] == 9
    assert Client.calls == 1


# Why a starter missed his xP ---------------------------------------------------------

def test_reason_says_why_a_starter_missed_his_xp():
    assert review.miss_reason(points=0, xp=4.2, minutes=0) == "didn't play"
    assert review.miss_reason(points=1, xp=4.2, minutes=25) == "under 60 minutes"
    assert review.miss_reason(points=2, xp=4.2, minutes=90) == "below xP"
    assert review.miss_reason(points=6, xp=4.2, minutes=90) == "at or above xP"
    assert review.miss_reason(points=6, xp=None, minutes=90) is None


# Transfers -----------------------------------------------------------------------

def stats(points_by_player):
    """Week stats where every listed player played 90 minutes."""
    return {player_id: {"points": points, "minutes": 90} for player_id, points in points_by_player.items()}


def test_transfer_is_scored_against_the_player_sold_until_he_goes_again():
    transfers = [{"event": 11, "element_in": 2, "element_out": 1}, {"event": 13, "element_in": 3, "element_out": 2}]
    weeks = {11: stats({1: 2, 2: 8}), 12: stats({1: 6, 2: 1}), 13: stats({1: 2, 2: 0, 3: 5})}
    record = review.transfer_record(transfers, weeks, chips={}, last_week=13)
    first, second = record
    assert (first["gameweek"], first["weekNet"], first["sinceNet"], first["weeks"]) == (11, 6, 1, 2)  # sold again in GW13
    assert (second["gameweek"], second["weekNet"], second["sinceNet"], second["weeks"]) == (13, 5, 5, 1)


def test_free_hit_transfers_only_count_for_their_week():
    transfers = [{"event": 12, "element_in": 2, "element_out": 1}]
    weeks = {12: stats({1: 2, 2: 8}), 13: stats({1: 6, 2: 1})}
    (only,) = review.transfer_record(transfers, weeks, chips={12: "freehit"}, last_week=13)
    assert (only["sinceNet"], only["weeks"], only["freeHit"]) == (6, 1, True)


# The plan against what you did ---------------------------------------------------------

PLANNED = {"moves": [{"out": 1, "in": 2}], "captain": 5, "chip": None}


def test_plan_check_scores_the_plans_moves_and_captain_against_yours():
    points = {1: 2, 2: 9, 3: 4, 4: 1, 5: 12, 6: 3}
    yours = [{"event": 13, "element_in": 4, "element_out": 3}]
    check = review.plan_check(PLANNED, yours, captain=6, chip=None, points=points)
    assert check["followedMoves"] is False
    assert check["planMovesNet"] == 7 and check["yourMovesNet"] == -3
    assert check["planCaptain"] == {"playerId": 5, "points": 12}
    assert check["captainGap"] == 9  # the plan's captain earned 12 extra, yours 3
    assert check["pointsGap"] == 19  # what following the plan's moves and captain would have added


def test_plan_check_scores_captains_without_a_triple_captain_chip():
    # The plan said Triple Captain on player 5. Chips are named, not scored,
    # so the captain gap is still 12 extra against 3 extra, not 24 against 3.
    points = {5: 12, 6: 3}
    check = review.plan_check({**PLANNED, "moves": [], "chip": "3xc"}, [], captain=6, chip=None, points=points)
    assert check["captainGap"] == 9 and check["pointsGap"] == 9
    assert check["planChip"] == "3xc"


def test_plan_check_knows_when_you_followed_the_plan():
    points = {1: 2, 2: 9, 5: 12}
    yours = [{"event": 13, "element_in": 2, "element_out": 1}]
    check = review.plan_check(PLANNED, yours, captain=5, chip=None, points=points)
    assert check["followedMoves"] is True and check["pointsGap"] == 0


def test_plan_check_is_empty_without_a_saved_plan():
    assert review.plan_check(None, [], captain=5, chip=None, points={}) is None


# Captain ------------------------------------------------------------------------------

def test_team_week_names_the_models_captain():
    picks = {"picks": [{"element": 100 + position, "position": position, "multiplier": 2 if position == 11 else 1,
                        "is_captain": position == 11, "is_vice_captain": position == 10} for position in range(1, 16)],
             "active_chip": None}
    history_row = {"event": 13, "points": 50, "event_transfers_cost": 0, "points_on_bench": 3, "overall_rank": 9}
    forecast = {"captain": 109, "expectedPoints": 60, "xp": {}}
    points = {100 + position: position for position in range(1, 16)}
    team = review.team_week(picks, history_row, None, points, forecast)
    assert team["modelCaptain"] == {"playerId": 109, "points": 9}


# Bench order -------------------------------------------------------------------------

def bench_picks(automatic_subs=()):
    """A 4-4-2: keeper, four defenders, four midfielders, two forwards, then bench keeper, defender, midfielder, forward."""
    return {"picks": [{"element": element, "position": position, "multiplier": 2 if position == 11 else 1, "is_captain": position == 11,
                       "is_vice_captain": position == 10} for position, element in enumerate(range(1, 16), start=1)],
            "active_chip": None, "automatic_subs": list(automatic_subs)}


ELEMENT_TYPES = {1: 1, 2: 2, 3: 2, 4: 2, 5: 2, 6: 3, 7: 3, 8: 3, 9: 3, 10: 4, 11: 4, 12: 1, 13: 2, 14: 3, 15: 4}


def test_bench_check_finds_points_a_better_bench_order_would_have_added():
    # Midfielder 6 didn't play. FPL brings on defender 13 (1 point); midfielder 14 scored 8.
    week = stats({player_id: 2 for player_id in range(1, 16)})
    week[6] = {"points": 0, "minutes": 0}
    week[13] = {"points": 1, "minutes": 90}
    week[14] = {"points": 8, "minutes": 90}
    check = review.bench_check(bench_picks([{"element_in": 13, "element_out": 6}]), week, ELEMENT_TYPES)
    assert check["autoSubs"] == [{"in": 13, "out": 6, "points": 1}]
    assert check["lostToOrder"] == 7
    assert check["bestOrder"][0] == 14


def test_bench_check_respects_the_formation():
    # Defenders 2 and 3 didn't play. In your order (13 DEF, 14 MID, 15 FWD)
    # defender 13 and midfielder 14 come on for 2 + 2. Forward 15 scored 10,
    # and he can come on for one of them as long as defender 13 replaces the
    # other, keeping three defenders: 12 points, so the order cost 8.
    week = stats({player_id: 2 for player_id in range(1, 16)})
    for defender in (2, 3):
        week[defender] = {"points": 0, "minutes": 0}
    week[15] = {"points": 10, "minutes": 90}
    check = review.bench_check(bench_picks(), week, ELEMENT_TYPES)
    assert check["lostToOrder"] == 8
    assert check["bestOrder"].index(15) < check["bestOrder"].index(14)


def test_bench_check_never_breaks_the_three_defender_minimum():
    # Defenders 2 and 3 didn't play and the bench defender didn't either, so
    # only one of them can be replaced: the side has to keep three defenders.
    week = stats({player_id: 2 for player_id in range(1, 16)})
    for defender in (2, 3, 13):
        week[defender] = {"points": 0, "minutes": 0}
    week[15] = {"points": 10, "minutes": 90}
    check = review.bench_check(bench_picks(), week, ELEMENT_TYPES)
    assert check["lostToOrder"] == 8  # your order brings on 14 (2); the best brings on 15 (10)


def test_bench_check_skips_a_bench_boost_week():
    picks = dict(bench_picks(), active_chip="bboost")
    assert review.bench_check(picks, stats({}), ELEMENT_TYPES) is None


# Model check across every player --------------------------------------------------------

def test_model_check_compares_xp_with_points_by_band_and_position():
    forecasts = {12: {1: 0.5, 2: 3.0, 3: 5.0}, 13: {1: 0.4, 2: 2.5, 3: 6.5}}
    weeks = {12: stats({1: 1, 2: 2, 3: 3}), 13: stats({1: 0, 2: 4, 3: 2})}
    check = model_check.calibration(forecasts, weeks, {1: 1, 2: 2, 3: 3})
    assert check["weeks"] == [12, 13] and check["playerWeeks"] == 6
    bands = {band["label"]: band for band in check["bands"]}
    assert bands["4-6"] == {"label": "4-6", "count": 1, "xp": 5.0, "points": 3.0}
    assert bands["6+"]["count"] == 1 and bands["0-2"]["count"] == 2
    positions = {row["position"]: row for row in check["positions"]}
    assert "GK" not in positions  # only players the model gave 2 xP or more, so benchwarmers don't hide a bias
    assert positions["MID"] == {"position": "MID", "count": 2, "xp": 5.75, "points": 2.5}


def test_model_check_is_empty_without_forecasts():
    assert model_check.calibration({}, {}, {}) is None


# The whole review ----------------------------------------------------------------------

def test_build_review_carries_transfers_the_plan_check_bench_and_model_check():
    bootstrap = {
        "events": [{"id": 12, "finished": True, "data_checked": True, "average_entry_score": 40, "highest_score": 90, "most_captained": 11},
                   {"id": 13, "finished": True, "data_checked": True, "average_entry_score": 45, "highest_score": 95, "most_captained": 11}],
        "elements": [{"id": player_id, "element_type": element_type} for player_id, element_type in ELEMENT_TYPES.items()] + [{"id": 16, "element_type": 4}],
    }
    entry_history = {"current": [
        {"event": 12, "points": 50, "event_transfers_cost": 0, "points_on_bench": 4, "overall_rank": 900},
        {"event": 13, "points": 60, "event_transfers_cost": 4, "points_on_bench": 6, "overall_rank": 700},
    ]}
    week = stats({player_id: 3 for player_id in range(1, 17)})
    stats_by_week = {12: week, 13: {**week, 16: {"points": 9, "minutes": 90}}}
    transfers = [{"event": 13, "element_in": 16, "element_out": 10}, {"event": 13, "element_in": 14, "element_out": 9}]
    forecast = {"captain": 11, "expectedPoints": 55, "xp": {"10": 4.0},
                "plan": {"moves": [{"out": 10, "in": 16}], "captain": 11, "chip": None, "hits": 0}}
    picks = bench_picks()
    result = review.build_review(bootstrap, {}, entry_history, picks, forecast, {12: picks, 13: picks}, {13: forecast},
                                 stats_by_week=stats_by_week, transfers=transfers, model_forecasts={13: {1: 3.0, 16: 6.0}})
    team = result["team"]
    assert [line["gameweek"] for line in team["transfers"]] == [13, 13]
    assert team["planCheck"]["followedMoves"] is False and team["planCheck"]["pointsGap"] == 4  # the extra move's hit
    assert team["bench"] is not None and team["benchCheck"]["lostToOrder"] == 0
    assert result["modelCheck"]["playerWeeks"] == 2
    weeks = {row["gameweek"]: row for row in result["season"]["weeks"]}
    assert weeks[13]["transferNet"] == 6 and weeks[13]["followedPlan"] is False
    assert weeks[12]["transferNet"] == 0 and weeks[12]["followedPlan"] is None


# What the sync saves ---------------------------------------------------------------------

def test_planned_week_keeps_the_plans_first_week_moves_captain_chip_and_hits():
    snapshot = {"solverPlan": {"weeks": [
        {"gameweek": 15, "moves": [{"out": 1, "in": 2, "priceNote": None, "value": 3.1}], "captain": 7, "chip": "3xc", "hits": 4},
        {"gameweek": 16, "moves": [], "captain": 7, "chip": None, "hits": 0},
    ]}}
    assert review.planned_week(snapshot, 15) == {"moves": [{"out": 1, "in": 2}], "made": [], "captain": 7, "chip": "3xc", "hits": 4}
    assert review.planned_week(snapshot, 16) is None  # only the coming week is saved
    assert review.planned_week({"solverPlan": None}, 15) is None


def test_model_forecast_saves_every_players_xp_for_one_week(tmp_path):
    from squadsense.storage import FileStorage

    storage = FileStorage(tmp_path)
    model_check.save_model_forecast(storage, 15, {1: {15: 3.456, 16: 2.0}, 2: {16: 1.0}})
    assert model_check.load_model_forecasts(storage) == {15: {1: 3.46}}


# Picks for a finished week -------------------------------------------------------------

class PicksClient:
    """Answers entry/{id}/event/{gw}/picks/ with FPL's automatic subs filled in, and counts the calls."""

    calls = 0

    def entry_picks(self, team_id, gameweek):
        PicksClient.calls += 1
        return {"picks": [], "automatic_subs": [{"element_in": 183, "element_out": 31}]}


def test_final_picks_replace_a_copy_saved_at_the_deadline(tmp_path):
    from squadsense import team_picks
    from squadsense.storage import FileStorage

    storage = FileStorage(tmp_path)
    # Saved straight after the deadline, before FPL made the automatic subs.
    storage.save_raw("picks/1001/13", {"picks": [], "automatic_subs": []})
    PicksClient.calls = 0
    first = team_picks.final_picks(PicksClient(), storage, 1001, 13)
    second = team_picks.final_picks(PicksClient(), storage, 1001, 13)
    assert first["automatic_subs"] == [{"element_in": 183, "element_out": 31}]
    assert second == first
    assert PicksClient.calls == 1


def test_final_picks_keep_the_saved_copy_when_fpl_fails(tmp_path):
    from squadsense import team_picks
    from squadsense.fpl_client import FplApiError
    from squadsense.storage import FileStorage

    class FailingClient:
        def entry_picks(self, team_id, gameweek):
            raise FplApiError("503 from FPL")

    storage = FileStorage(tmp_path)
    storage.save_raw("picks/1001/13", {"picks": [], "automatic_subs": []})
    assert team_picks.final_picks(FailingClient(), storage, 1001, 13) == {"picks": [], "automatic_subs": []}


def test_model_forecast_keeps_fpls_own_xp_beside_ours(tmp_path):
    from squadsense.storage import FileStorage

    storage = FileStorage(tmp_path)
    model_check.save_model_forecast(storage, 15, {1: {15: 3.0}}, fpl_xp={1: "2.5", 2: "1.0"})
    assert model_check.load_fpl_forecasts(storage) == {15: {1: 2.5, 2: 1.0}}


def test_model_check_scores_fpls_xp_and_a_half_and_half_blend():
    forecasts = {12: {1: 4.0, 2: 2.0}}
    fpl = {12: {1: 2.0, 2: 2.0}}
    weeks = {12: stats({1: 3, 2: 2})}
    check = model_check.calibration(forecasts, weeks, {1: 3, 2: 3}, fpl)
    assert check["versusFpl"] == {"count": 2, "ours": 0.5, "fpl": 0.5, "blend": 0.0}


# Moves made before the deadline --------------------------------------------------------

def test_planned_week_keeps_moves_already_marked_done_on_fpl():
    # Once a move is marked done, the sync plans from the squad after it, so
    # the plan's own first week no longer lists it. The saved plan must.
    snapshot = {"madeMoves": [{"gameweek": 15, "out": 9, "in": 8, "priceIn": 50}], "solverPlan": {"weeks": [
        {"gameweek": 15, "moves": [{"out": 3, "in": 4}], "captain": 7, "chip": None, "hits": 0},
    ]}}
    planned = review.planned_week(snapshot, 15)
    assert planned["moves"] == [{"out": 9, "in": 8}, {"out": 3, "in": 4}]
    assert planned["made"] == [{"out": 9, "in": 8}]


def test_with_made_moves_fills_in_a_plan_saved_without_them():
    saved = {"moves": [{"out": 3, "in": 4}], "captain": 7, "chip": None, "hits": 0}
    marks = [{"gameweek": 15, "out": 9, "in": 8, "priceIn": 50}, {"gameweek": 15, "out": 3, "in": 4, "priceIn": 60}]
    filled = review.with_made_moves(saved, marks)
    assert filled["moves"] == [{"out": 9, "in": 8}, {"out": 3, "in": 4}]  # a mark the plan still lists isn't counted twice
    assert filled["made"] == [{"out": 9, "in": 8}, {"out": 3, "in": 4}]


def test_with_made_moves_leaves_a_plan_that_already_has_them():
    saved = {"moves": [{"out": 9, "in": 8}], "made": [{"out": 9, "in": 8}], "captain": 7, "chip": None, "hits": 0}
    assert review.with_made_moves(saved, [{"gameweek": 15, "out": 1, "in": 2, "priceIn": 50}]) == saved
    assert review.with_made_moves(None, [{"gameweek": 15, "out": 1, "in": 2, "priceIn": 50}]) is None


def test_a_free_hit_played_as_planned_counts_as_following_the_plan():
    # The plan's Free Hit squad isn't saved as moves, and your Free Hit
    # transfers are the one-week squad, so the chip is what's compared.
    planned = {"moves": [], "made": [], "captain": 5, "chip": "freehit", "hits": 0}
    yours = [{"event": 14, "element_in": 2, "element_out": 1}]
    assert review.plan_check(planned, yours, captain=5, chip="freehit", points={})["followedMoves"] is True
    assert review.plan_check(planned, yours, captain=5, chip=None, points={})["followedMoves"] is False
    row = {"event": 14, "points": 50, "event_transfers_cost": 0, "points_on_bench": 0, "overall_rank": 1}
    event = {"average_entry_score": 40}
    week = review.season_week(row, event, {}, {"active_chip": "freehit", "picks": [{"element": 5, "position": 1, "is_captain": True, "multiplier": 2}]}, {"plan": planned, "expectedPoints": 50},
                              {}, yours, [])
    assert week["followedPlan"] is True


def test_players_in_transfers_and_the_plan_check_are_included_in_the_snapshot_players():
    team = {"starters": [], "bench": [], "transfers": [{"in": 656, "out": 4}],
            "planCheck": {"planMoves": [{"out": 31, "in": 60}], "planCaptain": {"playerId": 411, "points": 6}}}
    found = review.players_mentioned({"topPlayers": [], "mostCaptained": None, "team": team})
    assert {656, 4, 31, 60, 411} <= found


def test_saved_forecasts_get_the_moves_marked_done_that_week(tmp_path):
    from squadsense import sync
    from squadsense.storage import FileStorage
    import json
    storage = FileStorage(tmp_path)
    (tmp_path / "made_moves.json").write_text(json.dumps([{"teamId": 7, "gameweek": 15, "out": 9, "in": 8, "priceIn": 50}]))
    storage.save_raw(review.forecast_name(7, 15), {"plan": {"moves": [], "captain": 5, "chip": None, "hits": 0}})
    forecast = sync.saved_forecast(storage, 7, 15)
    assert forecast["plan"]["moves"] == [{"out": 9, "in": 8}]
    assert sync.saved_forecast(storage, 7, 16) is None
