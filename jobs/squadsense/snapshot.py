"""Runs the model and packs the results into one JSON "snapshot" for the website.

The website never does maths on raw FPL data. It reads the latest
snapshot and shows it. That keeps pages fast and means the Python model
is the only place the logic lives (apart from the planner's live budget
checks, which have to run in the browser as you click).
"""

from dataclasses import dataclass
from datetime import datetime, timezone

from . import flags, planner, review, rules, top_managers
from .captaincy import outcome_chances
from .chips import build_chip_plan, current_half
from .fixtures import FixtureModel, fixtures_by_team_and_week, team_ratings
from .lineups import build_lineups
from .model import apply_club_totals, expected_points_for_week, player_rates, with_crowd
from .player_detail import build_player_details, recent_gameweeks
from .price_watch import add_forecast_notes, add_price_timing, build_price_watch
from .strategy import cached_plan_and_chips
from .team_range import points_range
from .ticker import build_ticker

MODEL_VERSION = "v6"  # v6: unplayed matches left out (model.played_histories); v5: fitted minutes predictor (minutes.py); v4: club strength counted once, cards, minutes factors, defensive contribution counts, fixture bonus and saves; v3: availability by match for weeks after the next; v2: assist factor and forward bonus
PLANNING_WINDOW = 5
CANDIDATES_IN_SNAPSHOT = 30  # per position, for the planner's search table


@dataclass
class ModelResults:
    """What run_model() works out, kept together so build_snapshot() can reuse it."""

    expected_points: dict  # {player_id: {gameweek: xP}}
    schedule: dict  # {team_id: {gameweek: [match, ...]}}
    rates_by_player: dict  # {player_id: PlayerRates}
    fixture_model: FixtureModel
    pasts: dict  # {player_id: history_past rows}, as given to run_model()
    crowd_signals: tuple = ({}, {})  # (ownership, transfers) from crowd.live_signals, saved with the forecast


def run_model(bootstrap, fixtures, histories, first_week, pasts=None, market=None, crowd_signals=({}, {})):
    """Works out xP for every player for the next PLANNING_WINDOW gameweeks.

    `pasts` is {player_id: history_past rows}, used as each player's
    starting point. `market` is expected goals from bookmaker odds (see
    odds.market_goals), blended in for the matches it covers.
    `crowd_signals` is (ownership, transfers) from crowd.live_signals,
    used only while crowd.py's weights are set.
    """
    pasts = pasts or {}
    last_week = first_week + PLANNING_WINDOW - 1
    fixture_model = FixtureModel(team_ratings(bootstrap["teams"], fixtures, histories), market)
    schedule = fixtures_by_team_and_week(fixtures, first_week, last_week)

    rates_by_player = {
        player["id"]: player_rates(player, histories.get(player["id"], []), pasts.get(player["id"]))
        for player in bootstrap["elements"]
    }
    rates_by_player = apply_club_totals(bootstrap["elements"], histories, rates_by_player)
    rates_by_player = with_crowd(rates_by_player, crowd_signals)
    expected_points = {
        player["id"]: {
            week: expected_points_for_week(player, rates_by_player[player["id"]], schedule[player["team"]].get(week, []),
                                           fixture_model, later_week=week != first_week)
            for week in range(first_week, last_week + 1)
        }
        for player in bootstrap["elements"]
    }

    return ModelResults(expected_points, schedule, rates_by_player, fixture_model, pasts, crowd_signals)


@dataclass
class SnapshotExtras:
    """Inputs the sync reads beyond the model: last week's review, live picks and the top managers."""

    review: dict | None  # from review.build_review()
    live_picks: dict | None  # your picks for the week being played, and the top managers' ownership
    top_managers: dict | None = None  # the newest saved totals (top_managers.load_latest), None before the first run
    storage: object = None  # where the transfer plan is saved between runs (see strategy.py)


def captain_safety(chance_60_minutes):
    """Turns the chance of playing 60+ minutes into a short label."""
    if chance_60_minutes >= 0.9:
        return "Very safe"
    if chance_60_minutes >= 0.75:
        return "Safe"
    return "Some risk"


def describe_player(player, teams_by_id, expected_points, weeks, history_rows, selling_price=None):
    """The fields the website shows for one player.

    `form` is his points in each of his club's last six gameweeks, for the
    Dashboard's form sparkline. `setPieces` is his place in his club's
    order for each kind of set piece (1 means first choice). `fplXp` is
    FPL's own expected points for next week, shown as a second opinion.
    `seasonPoints` is his FPL points total so far this season, for the
    Planner's top scorers list.
    """
    return {
        "id": player["id"],
        "name": player["web_name"],
        "team": teams_by_id[player["team"]]["short_name"],
        "teamId": player["team"],
        "position": rules.POSITION_NAMES[player["element_type"]],
        "price": player["now_cost"],
        "sellingPrice": selling_price if selling_price is not None else player["now_cost"],
        "ownership": float(player["selected_by_percent"]),
        "chance": player.get("chance_of_playing_next_round"),
        "news": player.get("news") or "",
        "newsAdded": player.get("news_added"),  # when FPL added the news, for the Deadline room's NEW tag
        "yellowCards": player.get("yellow_cards", 0),
        "netTransfersToday": player["transfers_in_event"] - player["transfers_out_event"],
        "xp": {str(week): expected_points[player["id"]][week] for week in weeks},
        "windowXp": round(sum(expected_points[player["id"]][week] for week in weeks), 2),
        "form": [week["points"] for week in recent_gameweeks(history_rows)],
        "setPieces": {
            "penalties": player.get("penalties_order"),
            "corners": player.get("corners_and_indirect_freekicks_order"),
            "freeKicks": player.get("direct_freekicks_order"),
        },
        "fplXp": fpl_expected_points(player),
        "seasonPoints": player.get("total_points", 0),
    }


def fpl_expected_points(player):
    """FPL's own expected points for next week (`ep_next`), or None if it's missing."""
    value = player.get("ep_next")
    return float(value) if value not in (None, "") else None


def collect_flags(squad_ids, players_by_id, histories, fixtures):
    """Injury, suspension and rotation warnings for players in the squad."""
    matches_played = flags.club_matches_played(fixtures)
    warnings = []
    for player_id in squad_ids:
        player = players_by_id[player_id]
        checks = [
            ("injury", flags.injury_flag(player)),
            ("suspension", flags.suspension_flag(player, matches_played.get(player["team"], 0))),
            ("rotation", flags.rotation_flag(histories.get(player_id, []))),
        ]
        for kind, message in checks:
            if message:
                warnings.append({"playerId": player_id, "kind": kind, "message": message})
    return warnings


def transfer_suggestions(squad_state, players_by_id, expected_points, weeks):
    """Best single transfers, or none for a squad the model just picked.

    A model-picked squad is already the best one for the coming week, and
    it isn't a squad you own, so suggesting changes to it would mislead.
    """
    if squad_state.squad_source == "model":
        return []
    return planner.suggest_transfers(squad_state, players_by_id, expected_points, weeks)


def playing_squad(plan_week):
    """The 15 who play in one week of the plan: the Free Hit squad in a Free Hit week, your squad after its moves otherwise."""
    return plan_week["freeHitSquad"] or plan_week["squad"]


def align_plan_captains(solver_plan, players_by_id, expected_points):
    """Sets each plan week's captain to the highest-xP starter of the squad that plays, in place.

    That is the Planner's rule (bestLineup in web/lib/planning.ts). The
    solver can pick a different captain when two eleven-man choices score
    the same, so this keeps the plan, the Planner and the alerts on one name.
    """
    if not solver_plan:
        return
    for week in solver_plan["weeks"]:
        week["captain"] = planner.best_lineup(playing_squad(week), players_by_id, expected_points, week["gameweek"])["captain"]


def planned_lineup(solver_plan, squad_ids, players_by_id, expected_points, first_week):
    """The coming week's best eleven, bench, captain and vice from the plan's first week.

    Without a plan for that week (a model-picked squad), it's your own squad's best eleven.
    """
    first = solver_plan["weeks"][0] if solver_plan and solver_plan["weeks"] else None
    squad = playing_squad(first) if first and first["gameweek"] == first_week else squad_ids
    return planner.best_lineup(squad, players_by_id, expected_points, first_week)


def plan_chip(solver_plan, first_week):
    """The chip the plan plays in the coming week, or None."""
    first = solver_plan["weeks"][0] if solver_plan and solver_plan["weeks"] else None
    return first["chip"] if first and first["gameweek"] == first_week else None


def projection_range(planned, chip, players_by_id, model_results, first_week):
    """The planned eleven's 10th to 90th percentile points for the coming week (team_range.py).

    The captain counts twice, three times with Triple Captain, and the bench
    counts too with Bench Boost. Carries the eleven, captain and chip it was
    worked out for, so a page can tell whether it still matches what it shows.
    """
    counted = dict.fromkeys(planned["starters"], 1)
    if chip == "bboost":
        counted.update(dict.fromkeys(planned["bench"], 1))
    counted[planned["captain"]] = 3 if chip == "3xc" else 2
    entries = []
    for player_id, multiplier in counted.items():
        player = players_by_id[player_id]
        matches = model_results.schedule[player["team"]].get(first_week, [])
        entries.append((player, model_results.rates_by_player[player_id], matches, multiplier))
    expected = sum(model_results.expected_points[player_id][first_week] * multiplier for player_id, multiplier in counted.items())
    return {
        "week": first_week, "starters": planned["starters"], "captain": planned["captain"], "chip": chip,
        "expected": round(expected, 1), **points_range(entries, expected, model_results.fixture_model, seed=first_week),
    }


def build_snapshot(bootstrap, fixtures, histories, model_results, squad_state, team_entry, extras=None):
    """Builds the full snapshot the website reads.

    `model_results` is what run_model() returned for the same first week.
    `extras` is optional; without it the Top managers, Review and Live pages
    have nothing to show.
    """
    extras = extras or SnapshotExtras(review=None, live_picks=None)
    first_week = squad_state.gameweek
    weeks = list(range(first_week, first_week + PLANNING_WINDOW))
    expected_points = model_results.expected_points
    schedule = model_results.schedule
    rates_by_player = model_results.rates_by_player

    players_by_id = {player["id"]: player for player in bootstrap["elements"]}
    teams_by_id = {team["id"]: team for team in bootstrap["teams"]}
    squad_ids = squad_state.player_ids

    # Squad players plus the best options per position for the planner.
    included_ids = set(squad_ids)
    for position in rules.SQUAD_SHAPE:
        pool = sorted(
            (player for player in bootstrap["elements"] if player["element_type"] == position),
            key=lambda player: sum(expected_points[player["id"]][week] for week in weeks),
            reverse=True,
        )
        included_ids.update(player["id"] for player in pool[:CANDIDATES_IN_SNAPSHOT])

    # One strategy decides transfers and chips for every page (strategy.py).
    solver_plan, chip_values, chip_decisions, chip_source, roadmap_page = cached_plan_and_chips(
        extras.storage, bootstrap, fixtures, model_results, squad_state, weeks,
    )
    # The plan can buy anyone in its candidate pool, so make sure the website knows them.
    for plan_weeks in ((solver_plan or {}).get("weeks", []), (solver_plan or {}).get("normalTransfers", {}).get("weeks", [])):
        for week in plan_weeks:
            included_ids.update(move["in"] for move in week["moves"])
            included_ids.update(week["freeHitSquad"] or [])
    for squad in (solver_plan or {}).get("freeHitSquads", {}).values():
        included_ids.update(squad)
    align_plan_captains(solver_plan, players_by_id, expected_points)
    # The coming week's eleven as the plan plays it. Every page, the alerts
    # and the review use this one, so they all name the Planner's captain.
    planned = planned_lineup(solver_plan, squad_ids, players_by_id, expected_points, first_week)
    my_multipliers = {player_id: 2 if player_id == planned["captain"] else 1 for player_id in planned["starters"]}
    top = top_managers.summary(extras.top_managers, my_multipliers, lambda player: expected_points.get(player, {}).get(first_week, 0.0))
    included_ids.update(top_managers.players_mentioned(top) & set(players_by_id))  # a player FPL has since removed is left nameless
    included_ids.update(review.players_mentioned(extras.review))

    players = {
        str(player_id): describe_player(
            players_by_id[player_id], teams_by_id, expected_points, weeks,
            histories.get(player_id, []), squad_state.selling_prices.get(player_id),
        )
        for player_id in included_ids
    }

    lineups = {str(week): planner.best_lineup(squad_ids, players_by_id, expected_points, week) for week in weeks}
    captain_options = sorted(planned["starters"], key=lambda pid: expected_points[pid][first_week], reverse=True)[:5]

    next_event = next(event for event in bootstrap["events"] if event["id"] == first_week)
    price_forecast = extras.storage.load_raw("price_forecast") if extras.storage else None
    price_watch = build_price_watch(bootstrap, set(squad_ids), rules.POSITION_NAMES, price_forecast)
    add_forecast_notes(solver_plan, price_watch)
    ticker = build_ticker(model_results.fixture_model, fixtures, bootstrap["teams"], first_week)

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "modelVersion": MODEL_VERSION,
        "team": {
            "id": squad_state.team_id,
            "name": team_entry["name"],
            "manager": f'{team_entry["player_first_name"]} {team_entry["player_last_name"]}',
        },
        "gameweek": first_week,
        "deadline": next_event["deadline_time"],
        "weeks": weeks,
        "bank": squad_state.bank,
        "freeTransfers": squad_state.free_transfers,
        "squadValue": sum(squad_state.selling_prices.values()) + squad_state.bank,
        "estimatedFromPublicData": True,
        "squad": squad_ids,
        "players": players,
        "lineups": lineups,
        "plannedLineup": planned,
        "projectionRange": projection_range(planned, plan_chip(solver_plan, first_week), players_by_id, model_results, first_week),
        "captainOptions": [
            {
                "playerId": player_id,
                "xp": expected_points[player_id][first_week],
                "safety": captain_safety(rates_by_player[player_id].chance_60_minutes),
                "chance60": round(rates_by_player[player_id].chance_60_minutes, 2),
                **outcome_chances(
                    players_by_id[player_id], rates_by_player[player_id],
                    schedule[players_by_id[player_id]["team"]].get(first_week, []), model_results.fixture_model,
                ),
            }
            for player_id in captain_options
        ],
        "squadSource": squad_state.squad_source,
        "suggestions": add_price_timing(transfer_suggestions(squad_state, players_by_id, expected_points, weeks), price_watch),
        "solverPlan": solver_plan,
        "flags": collect_flags(squad_ids, players_by_id, histories, fixtures),
        "doubles": {
            str(week): sorted({
                teams_by_id[players_by_id[pid]["team"]]["short_name"]
                for pid in squad_ids
                if len(schedule[players_by_id[pid]["team"]].get(week, [])) > 1
            })
            for week in weeks
        },
        "priceWatch": price_watch,
        "chipPlan": build_chip_plan(
            bootstrap, fixtures, squad_state, chip_values, chip_decisions, chip_source,
            fixtures_by_team_and_week(fixtures, first_week, current_half(bootstrap, first_week)[1]),
        ),
        # Chip weeks and squad targets to GW38 (roadmap.py), for the Chips page.
        "roadmap": roadmap_page,
        "fixtureTicker": ticker,
        "predictedLineups": build_lineups(bootstrap, rates_by_player, squad_ids),
        # Not sent with pages; the player panel loads one entry at a time.
        "playerDetails": build_player_details(
            bootstrap, histories, model_results, squad_state, ticker, price_watch, rules.POSITION_NAMES
        ),
        "topManagers": top,
        "review": extras.review,
        # Not sent with pages either; only the Live page's API route reads it.
        "livePicks": extras.live_picks,
        "chipsUsed": [{"name": chip["name"], "gameweek": chip["event"]} for chip in squad_state.chips_used],
    }
