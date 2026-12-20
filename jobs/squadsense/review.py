"""The gameweek review: how last week went, and what the model got right.

Every sync saves a small "forecast" for the coming gameweek: the lineup,
the captain and each player's xP. Once that gameweek is over, the review
puts the forecast next to what happened:

- your points, overall rank and points left on the bench,
- the week's average and highest scores, and the most captained player,
- your captain's points against the best captain you could have picked,
- each starter's xP against his real points.

Teams that hadn't started yet (like a team created mid-season) get the
league-wide part only.

The season view lists every finished week since your team started: points
against the average, overall rank, bench points, the captain points lost
to a worse pick, and the forecast total where one was saved.
"""

from itertools import permutations

from . import model_check, rules, week_stats

TOP_PLAYERS_SHOWN = 8  # fills the Across FPL card beside "Expected vs scored"


def forecast_name(team_id, gameweek):
    return f"forecast/{team_id}/{gameweek}"


def save_forecast(storage, team_id, gameweek, lineup, squad_ids, expected_points, plan=None):
    """Stores this run's forecast for `gameweek`, overwriting earlier runs until the deadline.

    `plan` is the five-week plan's first week (planned_week), kept so the
    review can score it once the week is over: the saved plan itself is
    cleared after three gameweeks, the forecast is kept all season.
    """
    storage.save_raw(forecast_name(team_id, gameweek), {
        "gameweek": gameweek,
        "starters": lineup["starters"],
        "captain": lineup["captain"],
        "expectedPoints": lineup["expected_points"],
        "xp": {str(player_id): expected_points[player_id][gameweek] for player_id in squad_ids},
        "plan": plan,
    })


def planned_week(snapshot, gameweek):
    """The plan's moves, captain, chip and hits for `gameweek`, or None when the plan doesn't start there.

    Moves marked "Done on FPL" (the snapshot's `madeMoves`) come first. The
    sync plans from the squad after them, so the plan itself no longer lists
    them, and without them the review would say you strayed from the plan.
    """
    plan = snapshot.get("solverPlan")
    first = plan["weeks"][0] if plan and plan["weeks"] else None
    if not first or first["gameweek"] != gameweek:
        return None
    return with_made_moves({
        "moves": [{"out": move["out"], "in": move["in"]} for move in first["moves"]],
        "captain": first["captain"],
        "chip": first["chip"],
        "hits": first["hits"],
    }, snapshot.get("madeMoves") or [])


def with_made_moves(plan, marks):
    """`plan` with the moves marked done on FPL put first and listed under "made".

    A plan that already has "made" (saved since this was added) is returned
    as it is. Older saved plans get the marks from the made_moves table, so
    their weeks are judged the same way. A mark the plan still lists isn't
    counted twice.
    """
    if not plan or "made" in plan:
        return plan
    made = [{"out": mark["out"], "in": mark["in"]} for mark in marks]
    remaining = [move for move in plan["moves"] if move not in made]
    return {**plan, "moves": made + remaining, "made": made}


def followed_moves(plan_moves, your_moves, plan_chip, your_chip):
    """Whether you made the plan's moves: the same (out, in) pairs, or the same Free Hit.

    A Free Hit's transfers are the one-week squad, which the saved plan
    doesn't list as moves, so a Free Hit week compares the chip instead.
    """
    if plan_chip == "freehit" or your_chip == "freehit":
        return plan_chip == your_chip
    return sorted(plan_moves) == sorted(your_moves)


def plan_captain(forecast):
    """The captain SquadSense told you to pick: the plan's, or the forecast's own for weeks saved without a plan."""
    if not forecast:
        return None
    return (forecast.get("plan") or {}).get("captain") or forecast.get("captain")


def last_finished_week(bootstrap):
    """The latest gameweek whose points are final, or None before the season's first."""
    finished = [event for event in bootstrap["events"] if event["finished"] and event["data_checked"]]
    return finished[-1] if finished else None


def week_points(histories, gameweek):
    """{player_id: points} for one gameweek, adding up both matches in a double."""
    points = {}
    for player_id, rows in histories.items():
        week_rows = [row for row in rows if row["round"] == gameweek]
        if week_rows:
            points[player_id] = sum(row["total_points"] for row in week_rows)
    return points


def league_wide(event, points):
    """Average, highest, most captained and the week's best players."""
    top = sorted(points.items(), key=lambda item: item[1], reverse=True)[:TOP_PLAYERS_SHOWN]
    most_captained = event.get("most_captained")
    return {
        "average": event.get("average_entry_score"),
        "highest": event.get("highest_score"),
        "mostCaptained": {"playerId": most_captained, "points": points.get(most_captained, 0)} if most_captained else None,
        "topPlayers": [{"playerId": player_id, "points": score} for player_id, score in top],
    }


STARTING_POSITIONS = 11  # FPL lists the starting eleven in positions 1 to 11, the bench in 12 to 15


def lineup_split(picks):
    """(starting eleven, bench in order) by FPL's positions.

    Multipliers can't be used for this: in a Bench Boost week the bench has
    a multiplier too.
    """
    ordered = sorted(picks["picks"], key=lambda pick: pick["position"])
    return ([pick["element"] for pick in ordered if pick["position"] <= STARTING_POSITIONS],
            [pick["element"] for pick in ordered if pick["position"] > STARTING_POSITIONS])


def captain_choice(picks, points):
    """Your captain, the best captain your eleven offered, and the captain's multiplier (2, or 3 with Triple Captain)."""
    starters, _ = lineup_split(picks)
    captain_pick = next(pick for pick in picks["picks"] if pick["is_captain"])
    best_captain = max(starters, key=lambda player_id: points.get(player_id, 0))
    return captain_pick["element"], best_captain, captain_pick["multiplier"]


def miss_reason(points, xp, minutes):
    """Why a starter's points differ from his xP, or None when there was no xP to compare with.

    Minutes come first: a player who didn't play or came off early never had
    the chance to reach his xP, which says more about the team news than the model.
    """
    if xp is None:
        return None
    if minutes == 0:
        return "didn't play"
    if minutes < 60:
        return "under 60 minutes"
    return "below xP" if points < xp else "at or above xP"


def team_week(picks, history_row, previous_row, points, forecast, minutes=None):
    """Your own week: score, rank movement, captain choice and xP against points, starters and bench apart.

    `minutes` is {player_id: minutes} from the week's stats; without it the
    lines carry no reason for a missed xP.
    """
    starters, bench = lineup_split(picks)
    captain, best_captain, _ = captain_choice(picks, points)
    predicted = (forecast or {}).get("xp", {})
    vice = next((pick["element"] for pick in picks["picks"] if pick["is_vice_captain"]), None)
    model_captain = plan_captain(forecast)

    def line(player_id):
        xp = predicted.get(str(player_id))
        played = (minutes or {}).get(player_id)
        return {"playerId": player_id, "points": points.get(player_id, 0), "xp": xp, "minutes": played,
                "reason": miss_reason(points.get(player_id, 0), xp, played) if played is not None else None}

    return {
        "points": history_row["points"],
        "transferCost": history_row["event_transfers_cost"],
        "benchPoints": history_row["points_on_bench"],
        "overallRank": history_row["overall_rank"],
        "previousRank": previous_row["overall_rank"] if previous_row else None,
        "chip": picks.get("active_chip"),
        "captain": {"playerId": captain, "points": points.get(captain, 0)},
        "bestCaptain": {"playerId": best_captain, "points": points.get(best_captain, 0)},
        "modelCaptain": {"playerId": model_captain, "points": points.get(model_captain, 0)} if model_captain else None,
        "predictedTotal": forecast["expectedPoints"] if forecast else None,
        "viceCaptain": vice,
        "starters": [line(player_id) for player_id in starters],
        "bench": [line(player_id) for player_id in bench],
    }


def build_review(bootstrap, histories, entry_history, picks, forecast, picks_by_week=None, forecasts_by_week=None,
                 stats_by_week=None, transfers=None, model_forecasts=None, fpl_forecasts=None):
    """The review for the last finished gameweek, or None before any has finished.

    `picks` is your team's picks for that week (None if the team hadn't
    started), `entry_history` is entry/{id}/history/ (None for the same
    reason) and `forecast` is what save_forecast stored before it.
    `picks_by_week` and `forecasts_by_week` cover every finished week since
    your team started, for the season view. `stats_by_week` is FPL's final
    stats per finished week (week_stats.py); a week without them falls back
    to the saved histories' points. `transfers` is entry/{id}/transfers/ and
    `model_forecasts` every player's saved xP per week (model_check.py),
    and `fpl_forecasts` FPL's own xP saved beside it.
    """
    event = last_finished_week(bootstrap)
    if event is None:
        return None
    gameweek = event["id"]
    stats_by_week = stats_by_week or {}
    points = points_for_week(stats_by_week, histories, gameweek)
    element_types = {player["id"]: player["element_type"] for player in bootstrap.get("elements", [])}
    review = {"gameweek": gameweek, **league_wide(event, points), "team": None, "season": None,
              "modelCheck": model_check.calibration(model_forecasts or {}, stats_by_week, element_types, fpl_forecasts)}

    rows = {row["event"]: row for row in (entry_history or {}).get("current", [])}
    chips = {week: week_picks.get("active_chip") for week, week_picks in (picks_by_week or {}).items()}
    record = transfer_record(transfers or [], stats_by_week, chips, gameweek)
    if picks and gameweek in rows:
        review["team"] = team_with_checks(picks, rows, gameweek, points, forecast, stats_by_week.get(gameweek), transfers or [], element_types)
        review["team"]["transfers"] = record
    if rows:
        review["season"] = season_review(bootstrap, histories, rows, picks_by_week or {}, forecasts_by_week or {}, stats_by_week, transfers or [], record)
    return review


def points_for_week(stats_by_week, histories, gameweek):
    """{player_id: points} for one week: FPL's final stats when saved, the player histories otherwise."""
    if gameweek in stats_by_week:
        return week_stats.points_from_stats(stats_by_week[gameweek])
    return week_points(histories, gameweek)


def team_with_checks(picks, rows, gameweek, points, forecast, stats, transfers, element_types):
    """Your week (team_week) plus the plan check and the bench check."""
    minutes = {player_id: row["minutes"] for player_id, row in stats.items()} if stats else None
    team = team_week(picks, rows[gameweek], rows.get(gameweek - 1), points, forecast, minutes)
    captain = captain_choice(picks, points)[0]
    this_week = [transfer for transfer in transfers if transfer["event"] == gameweek]
    team["planCheck"] = plan_check((forecast or {}).get("plan"), this_week, captain, team["chip"], points, team["transferCost"])
    team["benchCheck"] = bench_check(picks, stats, element_types) if stats else None
    return team


def season_review(bootstrap, histories, history_rows, picks_by_week, forecasts_by_week, stats_by_week=None, transfers=(), record=()):
    """Every finished week since your team started, plus season totals.

    Each week has your points (after hits), overall rank, bench points, the
    FPL average and, where known, the forecast total, the captain points
    you gained or lost against the best captain in your eleven, the points
    that week's transfers gained against the players sold, and whether you
    made the plan's moves.
    """
    finished = {event["id"]: event for event in bootstrap["events"] if event["finished"] and event["data_checked"]}
    weeks = [season_week(row, finished[row["event"]], histories, picks_by_week.get(row["event"]), forecasts_by_week.get(row["event"]),
                         stats_by_week or {}, transfers, record)
             for row in sorted(history_rows.values(), key=lambda row: row["event"]) if row["event"] in finished]
    return {"weeks": weeks, "totals": season_totals(weeks)}


def season_week(history_row, event, histories, picks, forecast, stats_by_week, transfers, record):
    """One row of the season table."""
    gameweek = history_row["event"]
    plan = (forecast or {}).get("plan")
    week = {
        "gameweek": gameweek,
        "points": history_row["points"] - history_row["event_transfers_cost"],
        "average": event.get("average_entry_score"),
        "overallRank": history_row["overall_rank"],
        "benchPoints": history_row["points_on_bench"],
        "transferCost": history_row["event_transfers_cost"],
        "predicted": forecast["expectedPoints"] if forecast else None,
        "captainLost": None,
        "transferNet": sum(line["weekNet"] or 0 for line in record if line["gameweek"] == gameweek),
        "followedPlan": None,
    }
    if plan:
        your_moves = [(transfer["element_out"], transfer["element_in"]) for transfer in transfers if transfer["event"] == gameweek]
        plan_moves = [(move["out"], move["in"]) for move in plan["moves"]]
        week["followedPlan"] = followed_moves(plan_moves, your_moves, plan.get("chip"), (picks or {}).get("active_chip"))
    if picks:
        points = points_for_week(stats_by_week, histories, gameweek)
        captain, best_captain, multiplier = captain_choice(picks, points)
        # The captain's extra points are (multiplier - 1) times his score, so a
        # wrong pick costs that many times the gap to the best one.
        week["captainLost"] = (points.get(best_captain, 0) - points.get(captain, 0)) * (multiplier - 1)
    return week


def season_totals(weeks):
    """Season sums: points, bench points, hits, weeks above average and the captain record."""
    captain_weeks = [week for week in weeks if week["captainLost"] is not None]
    forecast_weeks = [week for week in weeks if week["predicted"] is not None]
    return {
        "weeks": len(weeks),
        "points": sum(week["points"] for week in weeks),
        "benchPoints": sum(week["benchPoints"] for week in weeks),
        "transferCost": sum(week["transferCost"] for week in weeks),
        "aboveAverage": sum(1 for week in weeks if week["average"] is not None and week["points"] > week["average"]),
        "captainWeeks": len(captain_weeks),
        "captainRight": sum(1 for week in captain_weeks if week["captainLost"] == 0),
        "captainLost": sum(week["captainLost"] for week in captain_weeks),
        "forecastWeeks": len(forecast_weeks),
        "forecastPredicted": round(sum(week["predicted"] for week in forecast_weeks), 1),
        "forecastActual": sum(week["points"] for week in forecast_weeks),
        "transferNet": sum(week["transferNet"] for week in weeks),
        "planWeeks": sum(1 for week in weeks if week["followedPlan"] is not None),
        "planFollowed": sum(1 for week in weeks if week["followedPlan"]),
    }


def players_mentioned(review):
    """Every player id the review refers to, so the snapshot can include them."""
    if not review:
        return set()
    ids = {line["playerId"] for line in review["topPlayers"]}
    if review["mostCaptained"]:
        ids.add(review["mostCaptained"]["playerId"])
    team = review["team"]
    if team:
        ids.update(line["playerId"] for line in team["starters"] + team.get("bench", []))
        # Transfers name both players, Free Hit buys included, so the page never falls back to an id.
        ids.update(player_id for line in team.get("transfers") or [] for player_id in (line["in"], line["out"]))
        check = team.get("planCheck") or {}
        ids.update(player_id for move in check.get("planMoves", []) for player_id in (move["out"], move["in"]))
        if check.get("planCaptain"):
            ids.add(check["planCaptain"]["playerId"])
    return ids


def week_points_of(stats_by_week, week, player_id):
    """One player's points in one week from the saved week stats, 0 if he isn't there."""
    return stats_by_week.get(week, {}).get(player_id, {}).get("points", 0)


def transfer_record(transfers, stats_by_week, chips, last_week):
    """Every transfer since your team started, scored on real points against the player sold.

    `transfers` is FPL's entry/{id}/transfers/ list, `chips` is {gameweek:
    chip name} and `last_week` the last finished week. Each transfer counts
    from its week until the player bought is sold again (or until
    `last_week`). A Free Hit transfer only counts for its own week, since
    the squad goes back afterwards. Weeks without saved stats are skipped.
    """
    ordered = sorted(transfers, key=lambda transfer: transfer["event"])
    return [transfer_line(transfer, ordered, stats_by_week, chips, last_week)
            for transfer in ordered if transfer["event"] <= last_week]


def held_until(transfer, ordered, chips, last_week):
    """The last week the player bought in `transfer` was in your squad."""
    if chips.get(transfer["event"]) == "freehit":
        return transfer["event"]
    sold = [later["event"] for later in ordered if later["element_out"] == transfer["element_in"] and later["event"] > transfer["event"]]
    return min(sold) - 1 if sold else last_week


def transfer_line(transfer, ordered, stats_by_week, chips, last_week):
    """One transfer: who came in and went out, the points gap in its week and over every week he was kept."""
    bought, sold, week = transfer["element_in"], transfer["element_out"], transfer["event"]
    kept = [held for held in range(week, held_until(transfer, ordered, chips, last_week) + 1) if held in stats_by_week]

    def gap(held):
        return week_points_of(stats_by_week, held, bought) - week_points_of(stats_by_week, held, sold)

    return {
        "gameweek": week, "in": bought, "out": sold,
        "weekNet": gap(week) if week in stats_by_week else None,
        "sinceNet": sum(gap(held) for held in kept),
        "weeks": len(kept),
        "freeHit": chips.get(week) == "freehit",
    }


def moves_net(moves, points):
    """Points the players bought scored minus the points of the players sold, for (out, in) pairs."""
    return sum(points.get(bought, 0) - points.get(sold, 0) for sold, bought in moves)


def plan_check(planned, your_transfers, captain, chip, points, your_hits=0):
    """The plan's first week against what you did, scored on real points. None without a saved plan.

    `planned` is the forecast's plan ({"moves", "captain", "chip", "hits"}),
    `your_transfers` are your transfers that week and `captain` your
    captain. `pointsGap` is what following the plan's moves, hits and
    captain would have added (negative when your choices did better).
    Chips are named, not scored: there is no fair single number for a
    Wildcard or Free Hit the week it's played. So the captains are compared
    as normal captains, even when the plan or you chose Triple Captain.
    """
    if not planned:
        return None
    plan_moves = [(move["out"], move["in"]) for move in planned["moves"]]
    your_moves = [(transfer["element_out"], transfer["element_in"]) for transfer in your_transfers]
    plan_captain = planned.get("captain")
    # A captain's armband adds his points once more, so the gap is the difference in points.
    captain_gap = points.get(plan_captain, 0) - points.get(captain, 0)
    hits_gap = your_hits - planned.get("hits", 0)
    plan_net, your_net = moves_net(plan_moves, points), moves_net(your_moves, points)
    return {
        "planMoves": [{"out": sold, "in": bought} for sold, bought in plan_moves],
        "followedMoves": followed_moves(plan_moves, your_moves, planned.get("chip"), chip),
        "planMovesNet": plan_net,
        "yourMovesNet": your_net,
        "planCaptain": {"playerId": plan_captain, "points": points.get(plan_captain, 0)} if plan_captain else None,
        "captainGap": captain_gap,
        "planChip": planned.get("chip"),
        "chip": chip,
        "pointsGap": plan_net - your_net + captain_gap + hits_gap,
    }


def bench_check(picks, stats, element_types):
    """Who FPL brought off the bench, and the points a different bench order would have added.

    None in a Bench Boost week, when the whole bench counts. The bench
    keeper always comes first, so only the order of the three outfield
    players is tried: all six orders, with FPL's substitution rules.
    """
    if picks.get("active_chip") == "bboost":
        return None
    starters, bench = lineup_split(picks)
    keeper, outfield = bench[0], bench[1:]

    def points_from(order):
        return sum(stats.get(sub, {}).get("points", 0) for sub in substitutes(starters, [keeper, *order], stats, element_types))

    # permutations() starts with your own order, so a tie keeps it.
    best = max(permutations(outfield), key=points_from)
    return {
        "autoSubs": [{"in": sub["element_in"], "out": sub["element_out"], "points": stats.get(sub["element_in"], {}).get("points", 0)}
                     for sub in picks.get("automatic_subs", [])],
        "yourOrder": outfield,
        "bestOrder": list(best),
        "lostToOrder": points_from(best) - points_from(outfield),
    }


def substitutes(starters, bench, stats, element_types):
    """The bench players FPL's automatic subs would bring on, in order.

    Each starter who didn't play is replaced by the first bench player who
    did and keeps the eleven legal: a keeper only for a keeper, and at least
    three defenders, two midfielders and one forward.
    """
    def played(player_id):
        return stats.get(player_id, {}).get("minutes", 0) > 0

    def is_keeper(player_id):
        return element_types[player_id] == rules.GOALKEEPER

    lineup, used = list(starters), []
    for starter in [player_id for player_id in starters if not played(player_id)]:
        for sub in bench:
            if sub in used or not played(sub) or is_keeper(sub) != is_keeper(starter):
                continue
            trial = [sub if player_id == starter else player_id for player_id in lineup]
            if rules.is_valid_formation([{"element_type": element_types[player_id]} for player_id in trial]):
                lineup, used = trial, used + [sub]
                break
    return used
