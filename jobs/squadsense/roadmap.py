"""The season roadmap: chip weeks and squad targets from the coming week to GW38.

The five-week plan (strategy.py) values a chip saved for later in the
half on today's squad, with no transfers. By a late double gameweek you
will have changed several players, so those later weeks were scored on a
squad you won't have, and chips got spent early. The roadmap fixes that:

1. The weeks left are split into windows of WINDOW_WEEKS that never
   cross the end of a chip half (GW19/GW20).
2. Each window gets a target squad: the best 15 for its weeks within
   your budget, built the same way the Wildcard check builds one.
3. Your projected squad moves toward each target one change a week,
   the normal free transfer, biggest gain first.
4. Each chip's value in each later week is worked out on that week's
   projected squad, and each half gets a week per chip.

strategy.py can use these values for its keep values (ROADMAP_KEEP_VALUES),
and the Chips page shows them.
"""

from collections import Counter
from dataclasses import dataclass, replace
from itertools import product

from . import chips, rules
from .chips import ChipValue
from .planner import WEEKLY_DISCOUNT, best_lineup

WINDOW_WEEKS = 5  # weeks per window; the same as the five-week plan and the Wildcard check
# Squads for the roadmap are picked from the best players in each position
# over the weeks left, not from all 700 or so, so the sync stays quick.
POOL_PER_POSITION = 40
PAIRING_WEEKS = 4  # a Bench Boost up to this many weeks after a Wildcard uses the Wildcard's squad


@dataclass
class Roadmap:
    """The roadmap for one team, worked out once per plan.

    `targets` is keyed by each window's first week; `values` and `picks`
    by each half's last week, for the weeks after the five-week plan.
    """

    windows: list
    targets: dict
    projected: dict
    values: dict
    picks: dict
    paired: dict  # {half stop: {wildcard week: {bench boost week: gain}}}


def windows(first_week, last_week, half_stops):
    """Blocks of up to WINDOW_WEEKS from `first_week` to `last_week`, split at each half's last week.

    `half_stops` are the last gameweek of each chip half, for example [19, 38].
    """
    blocks, start = [], first_week
    for stop in sorted(half_stops):
        end = min(stop, last_week)
        while start <= end:
            blocks.append(list(range(start, min(start + WINDOW_WEEKS - 1, end) + 1)))
            start = blocks[-1][-1] + 1
    return blocks


def window_xp(context, player_id, week):
    """A player's summed xP over the WINDOW_WEEKS starting at `week`, as far as the horizon goes."""
    by_week = context.expected_points.get(player_id, {})
    return sum(by_week.get(later, 0.0) for later in range(week, week + WINDOW_WEEKS) if later in context.horizon)


def swap_is_legal(squad, out_id, in_id, bank, prices, players_by_id):
    """True when swapping `out_id` for `in_id` keeps the position, the money and the club limit."""
    leaving, joining = players_by_id[out_id], players_by_id[in_id]
    if leaving["element_type"] != joining["element_type"]:
        return False
    if bank + prices[out_id] - prices[in_id] < 0:
        return False
    clubs = Counter(players_by_id[player_id]["team"] for player_id in squad if player_id != out_id)
    return clubs[joining["team"]] < rules.MAX_PER_CLUB


def best_swap(context, squad, target, bank, prices, week):
    """The legal swap toward `target` that gains the most window xP from `week`, or None if none gains anything."""
    best, best_gain = None, 0.0
    for out_id in (player_id for player_id in squad if player_id not in target):
        for in_id in (player_id for player_id in target if player_id not in squad):
            if not swap_is_legal(squad, out_id, in_id, bank, prices, context.players_by_id):
                continue
            gain = window_xp(context, in_id, week) - window_xp(context, out_id, week)
            if gain > best_gain:
                best, best_gain = (out_id, in_id), gain
    return best


def project_squads(context, prices, first_week, targets):
    """{week: squad} for the coming week and every week in `targets`, one change a week toward that week's target.

    `prices` holds what each player is worth to you: selling prices for
    today's squad, the current price for everyone else. The coming week
    keeps today's squad. If no legal swap gains anything, the squad stays
    as it is that week.
    """
    squad = list(context.squad_ids)
    bank = context.budget - sum(prices[player_id] for player_id in squad)
    projected = {first_week: list(squad)}
    for week in sorted(targets):
        if week <= first_week:
            continue
        swap = best_swap(context, squad, targets[week], bank, prices, week)
        if swap is not None:
            out_id, in_id = swap
            bank += prices[out_id] - prices[in_id]
            squad = [in_id if player_id == out_id else player_id for player_id in squad]
        projected[week] = list(squad)
    return projected


def open_chips(chips_used, start, stop):
    """The chips not yet played in the half from `start` to `stop`, in the Chip Planner's order."""
    return [chip for chip in chips.VALUED_CHIPS if chips.used_in_window(chips_used, chip, start, stop) is None]


def pick_score(picks, paired_bboost):
    """Total gain of one choice of weeks, with Bench Boost scored on a Wildcard squad when it follows one closely."""
    paired = paired_gain(picks, paired_bboost)
    return sum(paired if chip == "bboost" and paired is not None else value.gain for chip, (_, value) in picks.items())


def paired_gain(picks, paired_bboost):
    """Bench Boost's gain on the Wildcard's squad, or None when the two aren't paired in `picks`."""
    if "bboost" not in picks or "wildcard" not in picks:
        return None
    return paired_bboost.get(picks["wildcard"][0], {}).get(picks["bboost"][0])


def pick_half_weeks(values, paired_bboost):
    """A week (or none) for each chip in one half, one chip per week, with the biggest total gain.

    `values` is {chip: {week: ChipValue}}. `paired_bboost` is
    {wildcard week: {bench boost week: gain}} for a Bench Boost played on
    the Wildcard's squad. Tries every combination: four chips over at most
    19 weeks each is small enough. Returns {chip: {"week", "gain",
    "reason", "pairedWith"}} for each chip that adds something.
    """
    chip_names = list(values)
    options = [[None] + [week for week, value in values[chip].items() if value.gain > 0] for chip in chip_names]
    best, best_total = {}, 0.0
    for weeks in product(*options):
        chosen = [week for week in weeks if week is not None]
        if len(chosen) != len(set(chosen)):
            continue  # FPL allows one chip a week
        picks = {chip: (week, values[chip][week]) for chip, week in zip(chip_names, weeks) if week is not None}
        total = pick_score(picks, paired_bboost)
        if total > best_total:
            best, best_total = picks, total
    return describe_picks(best, paired_bboost)


def describe_picks(picks, paired_bboost):
    """The chosen weeks as plain dicts, with a reason for each."""
    described = {}
    paired = paired_gain(picks, paired_bboost)
    for chip, (week, value) in picks.items():
        if chip == "bboost" and paired is not None:
            wildcard_week = picks["wildcard"][0]
            reason = f"Played after the GW{wildcard_week} Wildcard, whose bench is expected to add {paired:.1f}."
            described[chip] = {"week": week, "gain": paired, "reason": reason, "pairedWith": wildcard_week}
        else:
            described[chip] = {"week": week, "gain": value.gain, "reason": value.reason, "pairedWith": None}
    return described


def candidate_pool(context):
    """The players roadmap squads are picked from: the best POOL_PER_POSITION per position over the weeks left, plus your squad."""
    def total(player):
        return sum(context.expected_points.get(player["id"], {}).values())

    chosen = {player_id for player_id in context.squad_ids}
    for position in rules.SQUAD_SHAPE:
        in_position = sorted((p for p in context.players if p["element_type"] == position), key=total, reverse=True)
        chosen.update(player["id"] for player in in_position[:POOL_PER_POSITION])
    return [player for player in context.players if player["id"] in chosen]


def lineup_xp(squad, context, week):
    """The best lineup's xP (captain counted twice) for one week."""
    return best_lineup(squad, context.players_by_id, context.expected_points, week)["expected_points"]


def bench_xp(squad, context, week):
    """The bench's xP for one week: what a Bench Boost adds."""
    bench = best_lineup(squad, context.players_by_id, context.expected_points, week)["bench"]
    return sum(context.expected_points[player_id][week] for player_id in bench)


def wildcard_on_projection(context, projected, week):
    """A Wildcard in `week`: the best squad for the next WILDCARD_WEEKS against the squads you're projected to have.

    The projected squads already include your normal transfers, so the
    gain is only what the Wildcard adds on top of them. Returns the
    ChipValue and the Wildcard's squad.
    """
    weeks = [later for later in context.horizon if week <= later < week + chips.WILDCARD_WEEKS]
    squad = chips.window_squad(context, weeks)
    gain = sum(
        WEEKLY_DISCOUNT ** offset * (lineup_xp(squad, context, later) - lineup_xp(projected[later], context, later))
        for offset, later in enumerate(weeks)
    )
    changes = len(set(squad) - set(projected[week]))
    reason = (f"A squad rebuilt for GW{weeks[0]}-{weeks[-1]} ({changes} changes) scores {gain:.1f} more "
              "than the squad you're likely to have by then.")
    return ChipValue(gain, reason, {"changes": changes}), squad


def half_values(context, projected, weeks, open_in_half):
    """{chip: {week: ChipValue}} for each open chip on the projected squads, and the Bench Boost pairings.

    Bench Boost, Triple Captain and Free Hit use the chip valuers in
    chips.py on that week's projected squad. The Wildcard uses
    wildcard_on_projection, and its squad gives the paired Bench Boost
    values for the weeks after it.
    """
    values, paired = {chip: {} for chip in open_in_half}, {}
    for week in weeks:
        on_week = replace(context, squad_ids=projected[week])
        for chip in open_in_half:
            if chip == "wildcard":
                values[chip][week], squad = wildcard_on_projection(context, projected, week)
                paired[week] = {
                    later: bench_xp(squad, context, later) for later in weeks if 0 < later - week <= PAIRING_WEEKS
                }
            else:
                values[chip][week] = chips.CHIP_VALUERS[chip](on_week, week)
    return values, paired


def build_roadmap(bootstrap, squad_state, context, plan_end):
    """The season roadmap: windows, their target squads, your projected squad and each half's chip weeks.

    `context` is the shared ChipContext (xP to the last gameweek). Chip
    values and picks only cover weeks after `plan_end`, the five-week
    plan's last week, since the plan decides the weeks inside it.
    """
    first_week = squad_state.gameweek
    halves = sorted({(chip["start_event"], chip["stop_event"]) for chip in bootstrap["chips"]})
    pool_context = replace(context, players=candidate_pool(context))
    blocks = windows(first_week, context.horizon[-1], [stop for _, stop in halves])
    targets = {block[0]: chips.window_squad(pool_context, block) for block in blocks}
    target_by_week = {week: targets[block[0]] for block in blocks for week in block}
    prices = {player["id"]: player["now_cost"] for player in context.players} | squad_state.selling_prices
    projected = project_squads(context, prices, first_week, target_by_week)

    values, picks, paired_by_half = {}, {}, {}
    for start, stop in halves:
        weeks = [week for week in context.horizon if max(start, plan_end + 1) <= week <= stop]
        if not weeks:
            continue
        values[stop], paired_by_half[stop] = half_values(pool_context, projected, weeks, open_chips(squad_state.chips_used, start, stop))
        picks[stop] = pick_half_weeks(values[stop], paired_by_half[stop])
    return Roadmap(windows=blocks, targets=targets, projected=projected, values=values, picks=picks, paired=paired_by_half)


def player_summary(player_id, context, weeks):
    """Name, club, position, price and summed xP over `weeks`, for the page."""
    player = context.players_by_id[player_id]
    return {
        "id": player_id,
        "name": player.get("web_name", str(player_id)),
        "club": context.teams_by_id[player["team"]]["short_name"],
        "position": player["element_type"],
        "price": player["now_cost"],
        "xp": round(sum(context.expected_points[player_id].get(week, 0.0) for week in weeks), 1),
    }


def top_clubs(target, context, weeks, count=3):
    """The clubs the target squad leans on most, by their players' summed xP in the window."""
    by_club = Counter()
    for player_id in target:
        club = context.teams_by_id[context.players_by_id[player_id]["team"]]["short_name"]
        by_club[club] += sum(context.expected_points[player_id].get(week, 0.0) for week in weeks)
    return [club for club, _ in by_club.most_common(count)]


def window_entry(block, season_roadmap, context):
    """One window for the page: its target squad, the changes from today's squad and the xP of each."""
    target, today = season_roadmap.targets[block[0]], context.squad_ids

    def squad_total(squad_for):
        """Summed lineup xP over the window, with `squad_for(week)` giving each week's squad."""
        return round(sum(lineup_xp(squad_for(week), context, week) for week in block), 1)

    return {
        "weeks": [block[0], block[-1]],
        "target": target,
        "out": [player_summary(player_id, context, block) for player_id in today if player_id not in target],
        "in": [player_summary(player_id, context, block) for player_id in target if player_id not in today],
        "targetXp": squad_total(lambda week: target),
        "projectedXp": squad_total(lambda week: season_roadmap.projected[week]),
        "todayXp": squad_total(lambda week: today),
        "topClubs": top_clubs(target, context, block),
    }


def picks_after_plan(season_roadmap, decisions, halves):
    """The roadmap's picks for the page, leaving out chips the five-week plan already plays in that half.

    The remaining chips are picked again, since freeing a week can move them.
    """
    final = {}
    for start, stop in halves:
        planned = {chip for chip, decision in decisions.items() if decision.get("action") == "play" and start <= decision.get("week", 0) <= stop}
        left = {chip: by_week for chip, by_week in season_roadmap.values.get(stop, {}).items() if chip not in planned}
        final[stop] = pick_half_weeks(left, season_roadmap.paired.get(stop, {}))
    return final


def chips_in_week(week, decisions, picks_by_half, chips_used):
    """The chips on the strip for one week: played, played by the five-week plan, or pencilled in by the roadmap."""
    marks = [{"chip": played["name"], "source": "played", "gain": None} for played in chips_used if played["event"] == week]
    marks += [
        {"chip": chip, "source": "plan", "gain": decision.get("gain")}
        for chip, decision in decisions.items() if decision.get("action") == "play" and decision.get("week") == week
    ]
    for picks in picks_by_half.values():
        marks += [{"chip": chip, "source": "roadmap", "gain": round(pick["gain"], 1)} for chip, pick in picks.items() if pick["week"] == week]
    return marks


def week_entry(week, first_week, context, decisions, picks_by_half, chips_used, half_stops):
    """One week of the strip: its half, how rough the estimate is, blanks, doubles and chips."""
    clubs = context.teams_by_id
    return {
        "gameweek": week,
        "half": 1 if week <= min(half_stops) else 2,
        "quality": chips.estimate_quality(week, first_week),
        "blanks": sorted(clubs[club]["short_name"] for club in clubs if not context.schedule.get(club, {}).get(week)),
        "doubles": sorted(clubs[club]["short_name"] for club in clubs if len(context.schedule.get(club, {}).get(week, [])) > 1),
        "chips": chips_in_week(week, decisions, picks_by_half, chips_used),
    }


def next_best(chip, pick_week, values):
    """The chip's best other week in the half, so the page can say how close the call is."""
    others = [(week, value.gain) for week, value in values.get(chip, {}).items() if week != pick_week and value.gain > 0]
    if not others:
        return None
    week, gain = max(others, key=lambda item: item[1])
    return {"week": week, "gain": round(gain, 1)}


def half_entry(start, stop, decisions, season_roadmap, picks_by_half, chips_used):
    """One half for the page: chips left, and each chip's week from the plan or the roadmap."""
    open_now = open_chips(chips_used, start, stop)
    rows = []
    for chip in open_now:
        decision = decisions.get(chip, {})
        if decision.get("action") == "play" and start <= decision.get("week", 0) <= stop:
            rows.append({"chip": chip, "label": chips.CHIP_LABELS[chip], "week": decision["week"], "gain": decision.get("gain"),
                         "reason": decision.get("planReason", "Played by the five-week plan."), "source": "plan", "nextBest": None})
            continue
        pick = picks_by_half.get(stop, {}).get(chip)
        if pick is not None:
            rows.append({"chip": chip, "label": chips.CHIP_LABELS[chip], "week": pick["week"], "gain": round(pick["gain"], 1),
                         "reason": pick["reason"], "source": "roadmap",
                         "nextBest": next_best(chip, pick["week"], season_roadmap.values.get(stop, {}))})
    return {"start": start, "stop": stop, "chipsLeft": len(open_now), "picks": rows}


def roadmap_page(season_roadmap, decisions, squad_state, bootstrap, context):
    """Everything the Chips page needs from the roadmap, ready for the snapshot.

    Inside the five-week plan the chips come from `decisions` (strategy.py),
    so the two never disagree; after it they come from the roadmap.
    """
    first_week = squad_state.gameweek
    halves = sorted({(chip["start_event"], chip["stop_event"]) for chip in bootstrap["chips"]})
    stops = [stop for _, stop in halves]
    picks_by_half = picks_after_plan(season_roadmap, decisions, halves)
    return {
        "weeks": [
            week_entry(week, first_week, context, decisions, picks_by_half, squad_state.chips_used, stops)
            for week in context.horizon
        ],
        "halves": [
            half_entry(start, stop, decisions, season_roadmap, picks_by_half, squad_state.chips_used)
            for start, stop in halves if stop >= first_week
        ],
        "windows": [window_entry(block, season_roadmap, context) for block in season_roadmap.windows],
    }
