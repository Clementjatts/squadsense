"""Checks team_range.py's projected range against real weeks, and fits its width.

For each week of the downloaded seasons it picks the model's best eleven
and captain from what was known before that week (like backtest.py),
simulates that eleven's week, and looks up what those players really
scored. A range from the 10th to the 90th percentile is honest when about
a tenth of real scores fall below it and a tenth above it.

It prints, for the simulation's own spread and for the fitted width:
how many weeks fell below, inside and above. The width is fitted fairly
too: for each season, it's fitted on the other seasons and checked on
the one left out. The fit on every season is printed last, to copy into
team_range.SPREAD_SCALE.

The eleven is the best one from every player in the league, with no
budget, so it is a little stronger than a real squad. Automatic subs are
left out on both sides: a starter who doesn't play scores 0.

Run from jobs/:  python -m squadsense.team_range_backtest [--reuse]
"""

import argparse
import json
from dataclasses import asdict
from pathlib import Path

from . import model
from .backtest import load_seasons, week_contexts
from .captain_calibration import player_week_points
from .fixtures import fixtures_by_team_and_week
from .planner import best_lineup
from .team_range import RangeCall, coverage, fit_scale, simulated_spread

CALLS_FILE = "team_range_calls.json"
POOL_PER_WEEK = 60  # the best eleven always comes from the top few dozen by xP


def week_options(season, context):
    """{player_id: (player, rates, matches, xP)} for everyone with a match this week."""
    schedule = fixtures_by_team_and_week(season.fixtures, context.week, context.week)
    options = {}
    for player_id, earlier in context.past_histories.items():
        if not earlier:
            continue
        team = earlier[-1]["team"]
        matches = schedule.get(team, {}).get(context.week, [])
        if not matches:
            continue
        player = dict(season.players[player_id], team=team, chance_of_playing_next_round=None)
        rates = model.player_rates(player, earlier, season.pasts.get(player_id))
        options[player_id] = (player, rates, matches, model.expected_points_for_week(player, rates, matches, context.fixture_model))
    return options


def range_call(season, context, simulations):
    """One week: the model's best eleven and captain, its simulated spread and its real points."""
    options = week_options(season, context)
    pool = sorted(options, key=lambda player_id: options[player_id][3], reverse=True)[:POOL_PER_WEEK]
    players_by_id = {player_id: options[player_id][0] for player_id in pool}
    expected_points = {player_id: {context.week: options[player_id][3]} for player_id in pool}
    lineup = best_lineup(pool, players_by_id, expected_points, context.week)
    multipliers = {player_id: 2 if player_id == lineup["captain"] else 1 for player_id in lineup["starters"]}
    entries = [(options[player_id][0], options[player_id][1], options[player_id][2], multiplier) for player_id, multiplier in multipliers.items()]
    expected = sum(options[player_id][3] * multiplier for player_id, multiplier in multipliers.items())
    mean, low, high = simulated_spread(entries, context.fixture_model, simulations, seed=context.week)
    points = sum(player_week_points(season.histories[player_id], context.week) * multiplier for player_id, multiplier in multipliers.items())
    return RangeCall(season.name, context.week, expected, mean, low, high, points)


def coverage_line(label, calls, scale):
    """"label: n weeks, below x%, inside y%, above z%" at this scale."""
    below, above = coverage(calls, scale)
    return f"  {label:<28} {len(calls):5} weeks  below {below:5.1%}  inside {1 - below - above:5.1%}  above {above:5.1%}"


def report(calls):
    """Coverage with the raw spread, season by season with a width fitted on the others, then the overall fit."""
    lines = ["Team range, 10th to 90th percentile (aim: 10% below, 80% inside, 10% above)"]
    lines.append(coverage_line("Simulation as it is (1.0)", calls, 1.0))
    for season in sorted({call.season for call in calls}):
        scale = fit_scale([call for call in calls if call.season != season])
        lines.append(coverage_line(f"{season}, width {scale:.2f}", [call for call in calls if call.season == season], scale))
    scale = fit_scale(calls)
    lines.append(coverage_line(f"Every season, width {scale:.2f}", calls, scale))
    gaps = [call.points - call.expected for call in calls]
    lines.append(f"  Average real minus expected: {sum(gaps) / len(gaps):+.1f} points")
    lines.append(f"  Fit on every season: SPREAD_SCALE = {scale:.2f}")
    return "\n".join(lines)


def simulate_calls(args):
    """Every past week's eleven, simulated and scored, then saved for --reuse."""
    calls = []
    for season in load_seasons(args.past_folder, args.live_folder, args.current):
        for context in week_contexts(season):
            calls.append(range_call(season, context, args.simulations))
        print(f"{season.name}: {len(calls)} weeks so far")
    Path(args.live_folder).mkdir(parents=True, exist_ok=True)
    Path(args.live_folder, CALLS_FILE).write_text(json.dumps([asdict(call) for call in calls]))
    return calls


def main():
    parser = argparse.ArgumentParser(description="Check and fit the width of the team's projected points range against real weeks.")
    parser.add_argument("--past-folder", default=".data/past", help="Folder with one subfolder per downloaded season")
    parser.add_argument("--live-folder", default=".data", help="The sync job's local data folder")
    parser.add_argument("--current", action="store_true", help="Also score this season from the live cache")
    parser.add_argument("--simulations", type=int, default=2000, help="Simulated weeks per eleven (the live site uses 2000)")
    parser.add_argument("--reuse", action="store_true", help=f"Score the weeks saved in {CALLS_FILE} without simulating again")
    args = parser.parse_args()

    if args.reuse:
        calls = [RangeCall(**row) for row in json.loads(Path(args.live_folder, CALLS_FILE).read_text())]
    else:
        calls = simulate_calls(args)
    print(report(calls))


if __name__ == "__main__":
    main()
