"""One chip strategy for the whole app.

Every page that talks about chips (the Chip Planner, the Dashboard's
"This week" card and the Planner) shows the decision made here, so they
can never disagree. The rules:

1. Plan five weeks of transfers and chips together (transfer_solver.py),
   aiming for the most expected points after hits.
2. Measure everything against what normal free transfers would do anyway.
   A Wildcard or Free Hit is only worth the part of the gap to the best
   squad that your normal transfers wouldn't close.
3. Each chip has a keep value: PLAY_SHARE of its best value later in the
   half, after the five weeks. The plan only plays a chip now if that
   beats saving it. (PLAY_SHARE came from the chip backtest.) For Bench
   Boost and Triple Captain, a known double gameweek later in the half
   counts DOUBLE_WEIGHT times.
4. A chip played now can't be played later, and the forecasts it relies
   on are rough, so each chip also has to clear its CHIP_MARGINS points
   before the plan uses it. The Wildcard's is largest, since it rebuilds
   the team and can't be undone.
5. Anything within CLOSE_CALL points of saving the chip is shown as a
   close call, for you to decide.

When the transfer plan can't run (a squad the model picked, or no plan
found in time), chips fall back to the simple best-week estimate and the
pages say so.

Solving the plan with every chip takes a minute or two, so the result is
saved and reused until something that matters changes: the gameweek,
your squad, bank, free transfers, chips used, injury news on your
players, or the saved plan being MAX_PLAN_AGE_HOURS old.
"""

import json
import logging
from collections import Counter
from datetime import datetime, timedelta, timezone

import numpy

from . import chips, roadmap
from .captaincy import outcome_chances
from .chips import ChipValue, chance_all_play
from .model import LATER_WEEK_PLAY_FACTOR
from .planner import WEEKLY_DISCOUNT, best_lineup
from .rules import GOALKEEPER
from .price_watch import likely_price_moves
from .squad_builder import pick_best_squad
from .transfer_solver import SOLVER_CHIPS, TransferSolverError, solve_transfer_plan

log = logging.getLogger("squadsense.strategy")

# Points a chip must beat saving it by before the plan plays it. Added to its keep value.
CHIP_MARGINS = {"wildcard": 5.0, "freehit": 0.0, "bboost": 0.0, "3xc": 0.0}
# When set, a chip's margin shrinks over its last this-many weeks before it
# expires, reaching 0 in its last week, so a chip worth a few points isn't left
# to expire unused. None keeps the full margin until the end. plan_backtest
# couldn't score it (every simulated half played all four chips by GW12), so
# it was switched on by Clement's choice on 6 December 2026: saving a chip in
# its last week is worth nothing.
CHIP_MARGIN_DECAY_WEEKS = 4
# When True, the plan counts bench cover: a starter who might not play is
# worth a little more, since the first substitute's xP fills in for him
# (autosub_cover). False leaves it out, as before.
AUTOSUB_COVER = False
CLOSE_CALL = 2.0  # points between playing and saving a chip that count as "your call"
MAX_PLAN_AGE_HOURS = 12  # re-plan at least twice a day, so new matches and form count
# How sure is each move: the plan is re-solved this many times with random
# noise on every player's xP, and each move's share of runs is shown.
SENSITIVITY_RUNS = 15
SENSITIVITY_SECONDS = 30  # per run; these runs only check the transfers, chips stay as decided
# Bench Boost and Triple Captain gain most in a double gameweek, so when the
# rest of the half has one for your squad, its value counts DOUBLE_WEIGHT
# times in their keep values: playing them earlier needs a clearly better
# week. 1.0 leaves keep values as they were. 1.2 lost 14.6 real points per
# half in plan_backtest (25 November 2026), so it stays at 1.0 for now.
# See docs/backtest-results.md.
DOUBLE_WEIGHT = 1.0
DOUBLE_CHIPS = ("bboost", "3xc")
# How many weeks ahead a double counts as known. None in the live app, where
# a double is only in FPL's fixture list once it has been announced. The
# backtests set it, since past fixture files already hold every double.
DOUBLE_NOTICE_WEEKS = None
# When True, keep values come from the season roadmap (roadmap.py), which
# values later weeks on the squad you're likely to have then, not today's.
# It stays off unless plan_backtest shows it winning; see docs/backtest-results.md.
ROADMAP_KEEP_VALUES = False
# Bump this whenever the strategy's rules change, so a saved plan made under old rules isn't reused.
STRATEGY_VERSION = 16  # 16: no +1 free transfer after a Wildcard or Free Hit week; 15: chip margins fall to 0 near expiry; 14: unplayed matches left out of histories; 13: saved chips take the roadmap's week; 12: season roadmap; 11: model v5 (fitted minutes); 10: model v4 (December 2026 xP changes); 9: only band 5 counts as a price change tonight (price_watch.py)


def scaled(value, keep_share, note):
    """A chip value reduced to the share normal transfers wouldn't win anyway."""
    return ChipValue(value.gain * keep_share, f"{value.reason} {note}", value.risk)


def against_normal_transfers(values, gap, normal_gain):
    """Wildcard and Free Hit values measured against normal transfers, not against doing nothing.

    `gap` is how far your squad is from the best one over the five weeks;
    `normal_gain` is how much of it the normal-transfer plan closes. The
    rest is what a chip can add. Bench Boost and Triple Captain don't
    depend on transfers, so they stay as they are.
    """
    share_left = max(0.0, 1 - normal_gain / gap) if gap > 0 else 1.0
    note = f"About {round((1 - share_left) * 100)}% of the gap would be closed by your normal transfers, so this counts the rest."
    adjusted = {}
    for chip, by_week in values.items():
        if chip in ("wildcard", "freehit"):
            adjusted[chip] = {week: scaled(value, share_left, note) for week, value in by_week.items()}
        else:
            adjusted[chip] = by_week
    return adjusted, share_left


def plays_twice(player_ids, context, week):
    """True when any of these players' clubs has two or more matches in `week`."""
    return any(len(chips.matches_in_week(context.players_by_id[player_id], context.schedule, week)) > 1 for player_id in player_ids)


def first_double_weeks(values, context, first_week, later):
    """{chip: week} with the first known double in `later` for Bench Boost and Triple Captain.

    Bench Boost counts a week where anyone in the squad plays twice;
    Triple Captain one where that week's captain does. A double more than
    DOUBLE_NOTICE_WEEKS after `first_week` isn't known yet.
    """
    known = [week for week in sorted(later) if DOUBLE_NOTICE_WEEKS is None or week - first_week <= DOUBLE_NOTICE_WEEKS]
    doubles = {}
    for chip in DOUBLE_CHIPS:
        for week in known:
            value = values.get(chip, {}).get(week)
            if value is None:
                continue
            players = [value.risk["captainId"]] if chip == "3xc" else context.squad_ids
            if plays_twice(players, context, week):
                doubles[chip] = week
                break
    return doubles


def weight_doubles(values, double_weeks):
    """A copy of `values` with each chip's first double week counted DOUBLE_WEIGHT times."""
    weighted = {}
    for chip, by_week in values.items():
        week = (double_weeks or {}).get(chip)
        weighted[chip] = dict(by_week)
        if week in by_week:
            value = by_week[week]
            weighted[chip][week] = ChipValue(value.gain * DOUBLE_WEIGHT, value.reason, value.risk)
    return weighted


def later_weeks(values, window_end, double_weeks=None):
    """The week after the window each chip would be saved for, sharing weeks out so no two chips land together.

    `double_weeks` (from first_double_weeks) weights known doubles before the weeks are chosen.
    """
    weighted = weight_doubles(values, double_weeks)
    after = {chip: {week: value for week, value in by_week.items() if week > window_end} for chip, by_week in weighted.items()}
    return chips.best_chip_weeks(after)


def keep_values(values, window_end, double_weeks=None):
    """What each chip is worth if saved: PLAY_SHARE of its value in its later week, plus its margin.

    A known double for Bench Boost or Triple Captain counts DOUBLE_WEIGHT times (see weight_doubles).
    """
    saved_for = later_weeks(values, window_end, double_weeks)
    weighted = weight_doubles(values, double_weeks)
    keep = {}
    for chip, by_week in weighted.items():
        week = saved_for.get(chip)
        keep[chip] = (chips.PLAY_SHARE * by_week[week].gain if week is not None else 0.0) + CHIP_MARGINS.get(chip, 0.0)
    return keep


def chip_margin(chip, week, stop):
    """The margin `chip` must clear when played in `week`, where `stop` is the last week it can be played.

    With CHIP_MARGIN_DECAY_WEEKS it falls in a straight line over that many
    weeks before `stop` and is 0 in `stop` itself, since saving the chip
    then is worth nothing.
    """
    full = CHIP_MARGINS.get(chip, 0.0)
    if not CHIP_MARGIN_DECAY_WEEKS:
        return full
    return full * min(1.0, (stop - week) / CHIP_MARGIN_DECAY_WEEKS)


def margin_refunds(chip_weeks, stop):
    """{chip: {week: points}}: how much of each chip's margin no longer applies in each week it may be played.

    keep_values adds the full margin; the solver gives this part back when
    the chip is played in that week.
    """
    return {
        chip: {week: CHIP_MARGINS.get(chip, 0.0) - chip_margin(chip, week, stop) for week in weeks}
        for chip, weeks in chip_weeks.items()
    }


def play_chance(rates, later_week):
    """His chance of playing at all: the next week's after FPL's flag, a later week's from his fit chances."""
    if later_week and rates.fit_chance_60 is not None:
        return (rates.fit_chance_60 + rates.fit_chance_under_60) * LATER_WEEK_PLAY_FACTOR
    return rates.chance_60_minutes + rates.chance_under_60


def autosub_cover(squad_state, players_by_id, expected_points, rates_by_player, weeks):
    """{player: {week: points}}: what bench cover adds to starting each player.

    If a starter doesn't play, FPL brings on the first substitute who
    keeps the formation legal. This counts his chance of not playing
    times the xP of your squad's best outfield substitute that week (the
    backup keeper for a keeper). It's rough: it uses today's squad's
    bench and ignores two starters missing at once.
    """
    cover = {}
    for index, week in enumerate(weeks):
        bench = best_lineup(squad_state.player_ids, players_by_id, expected_points, week)["bench"]
        keepers = [p for p in bench if players_by_id[p]["element_type"] == GOALKEEPER]
        outfield = [p for p in bench if players_by_id[p]["element_type"] != GOALKEEPER]
        sub_xp = {
            GOALKEEPER: expected_points.get(keepers[0], {}).get(week, 0.0) if keepers else 0.0,
            "outfield": expected_points.get(outfield[0], {}).get(week, 0.0) if outfield else 0.0,
        }
        for player_id, rates in rates_by_player.items():
            if player_id not in players_by_id or rates is None:
                continue
            is_keeper = players_by_id[player_id]["element_type"] == GOALKEEPER
            missing = max(0.0, 1.0 - play_chance(rates, later_week=index > 0))
            cover.setdefault(player_id, {})[week] = missing * sub_xp[GOALKEEPER if is_keeper else "outfield"]
    return cover


def roadmap_keep_values(season_roadmap, stop, chip_names):
    """Keep values from the season roadmap: PLAY_SHARE of each chip's roadmap week in this half, plus its margin."""
    picks = season_roadmap.picks.get(stop, {})
    return {
        chip: (chips.PLAY_SHARE * picks[chip]["gain"] if chip in picks else 0.0) + CHIP_MARGINS.get(chip, 0.0)
        for chip in chip_names
    }


def free_hit_squads(context, weeks):
    """The best one-week squad within your budget for each week, with its lineup score and captain."""
    best = {}
    for week in weeks:
        squad = pick_best_squad(context.players, context.expected_points, week, budget=context.budget)
        lineup = best_lineup(squad, context.players_by_id, context.expected_points, week)
        best[week] = {"points": lineup["expected_points"], "squad": squad, "captain": lineup["captain"]}
    return best


def move_values(plan_weeks, players_by_id, expected_points):
    """Adds each transfer's own share of the gain: the five-week xP lost if only that move were undone."""
    weeks = [week["gameweek"] for week in plan_weeks]

    def total(squads):
        return sum(
            WEEKLY_DISCOUNT ** offset * best_lineup(squad, players_by_id, expected_points, week)["expected_points"]
            for offset, (week, squad) in enumerate(zip(weeks, squads))
        )

    squads = [week["squad"] for week in plan_weeks]
    with_all = total(squads)
    for index, week in enumerate(plan_weeks):
        for move in week["moves"]:
            undone = [
                [move["out"] if player == move["in"] else player for player in squad] if later >= index else squad
                for later, squad in enumerate(squads)
            ]
            move["value"] = round(with_all - total(undone), 2)


def played_chip_details(chip, week_entry, context, gain):
    """The reason and risk for a chip the plan plays, using the plan's own squad that week (not today's)."""
    week = week_entry["gameweek"]
    players_by_id = context.players_by_id
    if chip == "3xc":
        captain = players_by_id[week_entry["captain"]]
        matches = chips.matches_in_week(captain, context.schedule, week)
        risk = {"captainId": captain["id"], **outcome_chances(captain, context.rates_by_player[captain["id"]], matches, context.fixture_model)}
        return f"{captain['web_name']} is the plan's captain that week, so his {gain:.1f} xP counts a third time.", risk
    if chip == "bboost":
        bench = best_lineup(week_entry["squad"], players_by_id, context.expected_points, week)["bench"]
        risk = {"allBenchPlay": round(chance_all_play(bench, players_by_id, context.rates_by_player, context.schedule, week), 2)}
        return f"The plan's bench that week ({', '.join(players_by_id[p]['web_name'] for p in bench)}) is expected to add {gain:.1f} xP.", risk
    if chip == "freehit":
        return f"A one-week squad scores {gain:.1f} xP more than your own squad would that week; yours comes back the week after.", {}
    changes = len(week_entry["moves"])
    return f"The plan rebuilds {changes} players that week, worth {gain:.1f} xP more than normal transfers.", {"changes": changes}


def add_price_notes(plan_weeks, price_moves):
    """Labels moves that tonight's likely price changes affect.

    The first week's moves are assumed to be made now, before 00:00 UK;
    later weeks' prices already include the change.
    """
    for index, week in enumerate(plan_weeks):
        for move in week["moves"]:
            rise_in, fall_out = price_moves.get(move["in"]) == 1, price_moves.get(move["out"]) == -1
            notes = []
            if rise_in:
                notes.append("buy now: likely to rise £0.1m tonight" if index == 0 else "priced £0.1m higher after tonight's likely rise")
            if fall_out:
                notes.append("sell now: likely to fall £0.1m tonight" if index == 0 else "sells for less after tonight's likely fall")
            move["priceNote"] = "; ".join(notes) or None


def noisy_expected_points(expected_points, rates_by_player, rng):
    """xP with random noise, larger for players whose minutes are less certain.

    The size follows open-fpl-solver's sensitivity runs: xP times
    (92 - expected minutes) / 134 times a standard normal draw, so a
    nailed-on 90-minute player moves very little and a rotation risk a lot.
    """
    noisy = {}
    for player_id, by_week in expected_points.items():
        rates = rates_by_player.get(player_id)
        minutes = rates.chance_60_minutes * 85 + rates.chance_under_60 * 25 if rates else 45
        spread = max(0.0, 92 - minutes) / 134
        noisy[player_id] = {week: max(0.0, xp + xp * spread * rng.standard_normal()) for week, xp in by_week.items()}
    return noisy


def add_sensitivity(plan, state, players_by_id, expected_points, rates_by_player, weeks, free_hit_best, price_moves):
    """Re-solves the plan SENSITIVITY_RUNS times with noisy xP and records how often each move comes back.

    The chips stay in the weeks the plan chose, so this measures how solid
    the transfers are, not the chip decisions. Seeded by gameweek, so the
    same data gives the same numbers.
    """
    rng = numpy.random.default_rng(state.gameweek)
    fixed_chips = {chip: [week] for chip, week in plan["chips"].items()}
    first_week_moves, any_week_moves, runs = Counter(), Counter(), 0
    for _ in range(SENSITIVITY_RUNS):
        noisy = noisy_expected_points(expected_points, rates_by_player, rng)
        try:
            run = solve_transfer_plan(state, players_by_id, noisy, weeks, fixed_chips, free_hit_best, None, price_moves, SENSITIVITY_SECONDS)
        except TransferSolverError:
            continue  # a run that finds no plan in time just doesn't count
        runs += 1
        for week in run["weeks"]:
            for move in week["moves"]:
                any_week_moves[(move["out"], move["in"])] += 1
                first_week_moves[(week["gameweek"], move["out"], move["in"])] += 1
    if runs == 0:
        return
    for week in plan["weeks"]:
        for move in week["moves"]:
            move["sameWeekShare"] = round(first_week_moves[(week["gameweek"], move["out"], move["in"])] / runs, 2)
            move["anyWeekShare"] = round(any_week_moves[(move["out"], move["in"])] / runs, 2)
    first = weeks[0]
    alternatives = [
        {"out": out_id, "in": in_id, "share": round(count / runs, 2)}
        for (week, out_id, in_id), count in first_week_moves.most_common()
        if week == first and not any(m["out"] == out_id and m["in"] == in_id for m in plan["weeks"][0]["moves"])
    ][:3]
    plan["sensitivity"] = {"runs": runs, "firstWeekAlternatives": alternatives}


def chip_gain_in_plan(chip, week_entry, values, players_by_id, expected_points):
    """What a chip adds in the week the plan plays it, read straight from the plan.

    Triple Captain: the captain's xP once more. Bench Boost: the bench's xP.
    Free Hit: the one-week squad's lineup minus your own squad's that week.
    Wildcard: its value against normal transfers (see against_normal_transfers).
    """
    week = week_entry["gameweek"]
    if chip == "wildcard":
        return values["wildcard"][week].gain
    lineup = best_lineup(week_entry["squad"], players_by_id, expected_points, week)
    if chip == "3xc":
        return expected_points[week_entry["captain"]][week]
    if chip == "bboost":
        return sum(expected_points[player][week] for player in lineup["bench"])
    return week_entry["xp"] - lineup["expected_points"]


def decide(chip, played_week, values, keep, marginal, first_week, saved_for, window_end):
    """One chip's decision for the pages: play (and when), save (and for when), or nothing worth doing.

    `saved_for` is later_weeks(): each chip's week after the window, with no two chips sharing one.
    A save is a close call when a week inside the window comes within CLOSE_CALL of the saved week.
    """
    best_later = saved_for.get(chip)
    best_now = max([value.gain for week, value in values.get(chip, {}).items() if week <= window_end] or [0.0])
    decision = {
        "keepValue": round(keep.get(chip, 0.0), 1),
        "laterWeek": best_later,
        "laterGain": round(values[chip][best_later].gain, 1) if best_later is not None else None,
    }
    if played_week is not None:
        saved_worth = keep.get(chip, 0.0) - CHIP_MARGINS.get(chip, 0.0)
        decision.update(
            action="play", week=played_week, gain=round(marginal, 1),
            closeCall=marginal - saved_worth < CLOSE_CALL, playNow=played_week == first_week,
        )
    elif best_later is not None:
        decision.update(action="save", week=best_later, gain=decision["laterGain"], closeCall=best_now >= decision["laterGain"] - CLOSE_CALL, playNow=False)
    else:
        decision.update(action="none", week=None, gain=None, closeCall=False, playNow=False)
    return decision


def align_saves_with_roadmap(values, decisions, season_roadmap, stop, plan_end):
    """Chip values and decisions for the Chips page, with every saved chip at the roadmap's week.

    Inside the five-week plan the values stay on today's squad, since the
    plan decides those weeks. After it they come from the roadmap's
    projected squad, and a chip the strategy saves takes the week the
    roadmap pencils it in, so the cards, the strip and the alerts all name
    the same week. A saved chip the roadmap doesn't pick keeps its week.
    Returns (page values, decisions).
    """
    later = season_roadmap.values.get(stop, {})
    page_values = {
        chip: {week: value for week, value in by_week.items() if week <= plan_end} | later.get(chip, {})
        for chip, by_week in values.items()
    }
    picks = roadmap.picks_after_plan(season_roadmap, decisions, [(0, stop)])[stop]
    aligned = {}
    for chip, decision in decisions.items():
        pick = picks.get(chip)
        if decision["action"] != "save" or pick is None:
            aligned[chip] = decision
            continue
        gain = round(pick["gain"], 1)
        best_now = max([value.gain for week, value in values.get(chip, {}).items() if week <= plan_end] or [0.0])
        aligned[chip] = {**decision, "week": pick["week"], "gain": gain, "laterWeek": pick["week"], "laterGain": gain,
                         "closeCall": best_now >= gain - CLOSE_CALL, "savedReason": pick["reason"]}
    return page_values, aligned


def estimate_only(values, first_week):
    """The fallback when there's no transfer plan: the simple best-week pick for each chip."""
    picks = chips.best_chip_weeks(values, this_week=first_week)
    return {
        chip: {
            "action": "play" if picks.get(chip) is not None else "none", "week": picks.get(chip),
            "gain": round(values[chip][picks[chip]].gain, 1) if picks.get(chip) is not None else None,
            "closeCall": False, "playNow": picks.get(chip) == first_week, "keepValue": None, "laterWeek": None, "laterGain": None,
        }
        for chip in values
    }


def plan_and_chips(bootstrap, fixtures, model_results, squad_state, weeks):
    """The five-week plan (with its explanation), every chip's decision and the season roadmap.

    Returns (solver_plan or None, chip values by week, decisions by chip, source,
    roadmap page), where source is "plan" or "estimate".
    """
    first_week = squad_state.gameweek
    start, stop = chips.current_half(bootstrap, first_week)
    half_weeks = list(range(first_week, stop + 1))
    context = chips.chip_context(bootstrap, fixtures, model_results, squad_state)
    available = [chip for chip in chips.VALUED_CHIPS if chips.used_in_window(squad_state.chips_used, chip, start, stop) is None]
    raw_values = chips.chip_values(available, half_weeks, squad_state, context)
    season_roadmap = roadmap.build_roadmap(bootstrap, squad_state, context, weeks[-1])

    def with_roadmap(plan, values, decisions, source):
        """The four results plus the roadmap for the Chips page, which shows these same decisions inside the plan."""
        return plan, values, decisions, source, roadmap.roadmap_page(season_roadmap, decisions, squad_state, bootstrap, context)

    if squad_state.squad_source == "model":
        return with_roadmap(None, raw_values, estimate_only(raw_values, first_week), "estimate")

    players_by_id, expected_points = context.players_by_id, model_results.expected_points
    try:
        price_moves = likely_price_moves(bootstrap)
        start_bonus = (autosub_cover(squad_state, players_by_id, expected_points, model_results.rates_by_player, weeks)
                       if AUTOSUB_COVER else None)
        normal = solve_transfer_plan(squad_state, players_by_id, expected_points, weeks, price_moves=price_moves, start_bonus=start_bonus)
        gap = chips.wildcard_value(context, first_week).gain
        values, share_left = against_normal_transfers(raw_values, gap, normal["gain"])
        double_weeks = first_double_weeks(values, context, first_week, [week for week in half_weeks if week > weeks[-1]])
        if ROADMAP_KEEP_VALUES:
            keep = roadmap_keep_values(season_roadmap, stop, available)
        else:
            keep = keep_values(values, weeks[-1], double_weeks)
        chip_weeks = chips.available_chip_weeks(bootstrap, squad_state, weeks, [chip for chip in SOLVER_CHIPS if chip in available])
        free_hit_best = free_hit_squads(context, chip_weeks.get("freehit", []))
        refunds = margin_refunds(chip_weeks, stop) if CHIP_MARGIN_DECAY_WEEKS else None
        plan = solve_transfer_plan(squad_state, players_by_id, expected_points, weeks, chip_weeks, free_hit_best, keep, price_moves,
                                   margin_refunds=refunds, start_bonus=start_bonus)
        if not plan["chips"]:
            # No chip beats saving it, so this is the normal-transfer problem. Use that
            # plan itself: two separate solves can stop on slightly different
            # near-best answers, and the pages must show one plan, not two.
            plan = dict(normal)
    except TransferSolverError as error:
        log.warning("Chips fall back to the simple estimate: %s", error)
        return with_roadmap(None, raw_values, estimate_only(raw_values, first_week), "estimate")

    weeks_by_number = {week["gameweek"]: week for week in plan["weeks"]}
    marginals = {
        chip: chip_gain_in_plan(chip, weeks_by_number[week], values, players_by_id, expected_points)
        for chip, week in plan["chips"].items()
    }
    move_values(plan["weeks"], players_by_id, expected_points)
    move_values(normal["weeks"], players_by_id, expected_points)
    add_price_notes(plan["weeks"], price_moves)
    add_price_notes(normal["weeks"], price_moves)
    add_sensitivity(plan, squad_state, players_by_id, expected_points, model_results.rates_by_player, weeks, free_hit_best, price_moves)
    saved_for = later_weeks({chip: by_week for chip, by_week in values.items() if chip not in plan["chips"]}, weeks[-1], double_weeks)
    decisions = {
        chip: decide(chip, plan["chips"].get(chip), values, keep, marginals.get(chip, 0.0), first_week, saved_for, weeks[-1])
        for chip in available
    }
    for chip, week in plan["chips"].items():
        reason, risk = played_chip_details(chip, weeks_by_number[week], context, marginals[chip])
        decisions[chip].update(planReason=reason, planRisk=risk)
    values, decisions = align_saves_with_roadmap(values, decisions, season_roadmap, stop, weeks[-1])
    plan.update(
        normalTransfers={"weeks": normal["weeks"], "gain": normal["gain"], "totalHits": normal["totalHits"]},
        gapToBest=round(gap, 1),
        normalShareOfGap=round(1 - share_left, 2),
        wildcardMargin=CHIP_MARGINS["wildcard"],
        closeCallPoints=CLOSE_CALL,
        # The best one-week squad for every week Free Hit could be played,
        # so the Planner can try it in any of them, not just the plan's pick.
        freeHitSquads={str(week): best["squad"] for week, best in free_hit_best.items()},
    )
    return with_roadmap(plan, values, decisions, "plan")


def plan_inputs_key(bootstrap, squad_state):
    """Everything that should trigger a fresh plan, as one string to compare."""
    players = {player["id"]: player for player in bootstrap["elements"]}
    return json.dumps({
        "strategyVersion": STRATEGY_VERSION,
        "gameweek": squad_state.gameweek,
        "squad": sorted(squad_state.player_ids),
        "bank": squad_state.bank,
        "freeTransfers": squad_state.free_transfers,
        "chipsUsed": sorted((chip["name"], chip["event"]) for chip in squad_state.chips_used),
        "sellingPrices": sorted(squad_state.selling_prices.items()),
        "news": [(player_id, players[player_id].get("chance_of_playing_next_round"), players[player_id].get("news")) for player_id in sorted(squad_state.player_ids)],
    }, sort_keys=True)


def values_to_json(values):
    return {chip: {str(week): vars(value) for week, value in by_week.items()} for chip, by_week in values.items()}


def values_from_json(saved):
    return {chip: {int(week): ChipValue(**value) for week, value in by_week.items()} for chip, by_week in saved.items()}


def refresh_price_notes(plan, bootstrap):
    """Re-labels a saved plan's moves with tonight's likely price changes.

    A plan is reused for up to 12 hours, but FPL's price predictor moves
    through the day. Only the "buy now" and "sell now" notes are redone;
    the moves themselves were chosen with the prices known when the plan
    was solved. Does nothing for an estimate-only result (no plan).
    """
    if not plan:
        return
    price_moves = likely_price_moves(bootstrap)
    add_price_notes(plan["weeks"], price_moves)
    add_price_notes(plan.get("normalTransfers", {}).get("weeks", []), price_moves)


def cached_plan_and_chips(storage, bootstrap, fixtures, model_results, squad_state, weeks):
    """plan_and_chips(), reusing the last result while nothing that matters has changed.

    A saved result from before STRATEGY_VERSION 11 has no roadmap, but its
    key holds the old version, so it is never reused.
    """
    name = f"strategy/{squad_state.team_id}/{squad_state.gameweek}"
    key = plan_inputs_key(bootstrap, squad_state)
    saved = storage.load_raw(name) if storage else None
    if saved and saved["key"] == key and datetime.now(timezone.utc) - datetime.fromisoformat(saved["savedAt"]) < timedelta(hours=MAX_PLAN_AGE_HOURS):
        log.info("Reusing the plan from %s (nothing that matters has changed)", saved["savedAt"])
        refresh_price_notes(saved["plan"], bootstrap)
        return saved["plan"], values_from_json(saved["values"]), saved["decisions"], saved["source"], saved["roadmap"]
    plan, values, decisions, source, roadmap_page = plan_and_chips(bootstrap, fixtures, model_results, squad_state, weeks)
    if storage:
        storage.save_raw(name, {
            "key": key, "savedAt": datetime.now(timezone.utc).isoformat(),
            "plan": plan, "values": values_to_json(values), "decisions": decisions, "source": source, "roadmap": roadmap_page,
        })
    return plan, values, decisions, source, roadmap_page
