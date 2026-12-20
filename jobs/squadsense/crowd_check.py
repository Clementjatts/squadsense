"""Would the top managers' nudge (crowd.py) have helped this season's forecasts?

Past seasons have no top-1,000 picks, so the top-1,000 version can only be
scored on weeks saved as they happened. For every saved forecast
(model_forecast/{gw}) with final points (week_stats/{gw}), this rebuilds
the nudge at each weight and scores it the way the backtest does:

- mae: average gap between xP and points, over players on 1 xP or more
- top20: average real points of the 20 highest-xP players
- captain: real points of the single highest-xP player

The ownership signal comes from the top 1,000's picks at the previous
deadline (top_managers/{gw-1}), the same ones the sync had. The transfer
signal only exists for forecasts saved since crowd.py was added.

Run from jobs/ (reads Supabase when DATABASE_URL is set, else .data):

    python -m squadsense.crowd_check
"""

import argparse
import statistics

from . import crowd
from .model_check import model_forecast_name
from .top_managers import saved_name
from .week_stats import week_stats_name

WEIGHTS = (0.0, 0.01, 0.02, 0.05, 0.1)
MIN_XP = 1.0  # players the model gave less than this barely matter to any decision
TOP_PICKS = 20


def week_inputs(storage, gameweek):
    """(raw xP, (ownership, transfers), points) for one week, or None without a forecast or final points.

    Raw xP is the saved xP with any nudge that was live taken back out.
    """
    forecast = storage.load_raw(model_forecast_name(gameweek))
    stats = storage.load_raw(week_stats_name(gameweek))
    if not forecast or not stats:
        return None
    saved_crowd = forecast.get("crowd") or {}
    players = {int(player_id): signals for player_id, signals in saved_crowd.get("players", {}).items()}
    live_weights = saved_crowd.get("weights", [0.0, 0.0])
    raw_xp = {}
    for player_id, xp in forecast["xp"].items():
        own, moved = players.get(int(player_id), (0.0, 0.0))
        raw_xp[int(player_id)] = xp / (1 + live_weights[0] * own + live_weights[1] * moved)
    shares = crowd.top_ownership(storage.load_raw(saved_name(gameweek - 1)))
    ownership = crowd.relative_ownership({player_id: shares.get(player_id, 0.0) for player_id in raw_xp}) if shares else {}
    transfers = {player_id: moved for player_id, (_, moved) in players.items()}
    points = {int(player_id): line["points"] for player_id, line in stats.items()}
    return raw_xp, (ownership, transfers), points


def nudged(raw_xp, signals, ownership_weight, transfer_weight):
    """{player_id: xP} with the nudge at these weights."""
    ownership, transfers = signals
    return {player_id: xp * (1 + ownership_weight * ownership.get(player_id, 0.0) + transfer_weight * transfers.get(player_id, 0.0))
            for player_id, xp in raw_xp.items()}


def week_scores(xp, points):
    """(mae, top20, captain) for one week's forecast against its points."""
    scored = [player_id for player_id in xp if player_id in points]
    counted = [player_id for player_id in scored if xp[player_id] >= MIN_XP]
    ranked = sorted(scored, key=lambda player_id: xp[player_id], reverse=True)
    return (
        statistics.mean(abs(xp[player_id] - points[player_id]) for player_id in counted) if counted else 0.0,
        statistics.mean(points[player_id] for player_id in ranked[:TOP_PICKS]) if ranked else 0.0,
        points[ranked[0]] if ranked else 0,
    )


def report(weeks):
    """A plain-text table: one line per weight and signal, averaged over the weeks given as {gw: week_inputs}."""
    lines = [f"Weeks scored: {', '.join(f'GW{gw}' for gw in sorted(weeks)) or 'none yet'}",
             f'{"signal":10} {"weight":>6} {"mae":>6} {"top20":>6} {"captain":>7}']
    for signal in ("ownership", "transfers", "both"):
        for weight in WEIGHTS:
            ownership_weight = weight if signal in ("ownership", "both") else 0.0
            transfer_weight = weight if signal in ("transfers", "both") else 0.0
            scores = [week_scores(nudged(raw_xp, signals, ownership_weight, transfer_weight), points)
                      for raw_xp, signals, points in weeks.values()]
            if scores:
                mae, top20, captain = (statistics.mean(column) for column in zip(*scores))
                lines.append(f"{signal:10} {weight:6.2f} {mae:6.3f} {top20:6.2f} {captain:7.2f}")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Score the top managers' nudge on this season's saved forecasts.")
    parser.add_argument("--local-folder", default=".data", help="The sync job's local data folder, used when DATABASE_URL isn't set")
    args = parser.parse_args()
    # Imported here: sync imports most of the package, which this module's tests don't need.
    from .sync import choose_storage

    storage = choose_storage(args.local_folder)
    forecast_weeks = sorted(saved["gameweek"] for saved in storage.load_raws("model_forecast/"))
    found = {gameweek: week_inputs(storage, gameweek) for gameweek in forecast_weeks}
    # Only weeks with a signal can show a difference; the rest would dilute it.
    weeks = {gameweek: inputs for gameweek, inputs in found.items() if inputs is not None and any(inputs[1])}
    print(report(weeks))


if __name__ == "__main__":
    main()
