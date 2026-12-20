"""How close the model's xP came to real points, across every player.

Each sync saves the model's xP for every player for the coming gameweek
as model_forecast/{gw}, overwriting earlier runs until the deadline. Once
that week's points are final, the Review page compares the two in xP bands
and by position. Your own eleven is too few players to judge the model
on; every player in the game gives several hundred a week.
"""

from . import crowd, rules

# xP bands: (label, lowest xP, highest xP). The top bands hold the players
# the planner buys and captains, so a bias there matters most.
XP_BANDS = [("0-2", 0, 2), ("2-4", 2, 4), ("4-6", 4, 6), ("6+", 6, float("inf"))]
# The position rows only count players the model expected to play a real
# part. Hundreds of benchwarmers on 0 xP and 0 points would hide a bias.
POSITION_MIN_XP = 2


def model_forecast_name(gameweek):
    return f"model_forecast/{gameweek}"


def save_model_forecast(storage, gameweek, expected_points, fpl_xp=None, crowd_signals=None):
    """Stores every player's xP for `gameweek`, overwriting earlier runs until the deadline.

    `fpl_xp` is FPL's own expected points for the same week ({player_id:
    ep_next}), kept beside ours so the two can be compared once the
    week's points are in. `crowd_signals` is (ownership, transfers) from
    crowd.live_signals, kept with the multiplier in use so crowd_check
    can score the nudge at any weight.
    """
    saved = {
        "gameweek": gameweek,
        "xp": {str(player_id): round(weeks[gameweek], 2) for player_id, weeks in expected_points.items() if gameweek in weeks},
    }
    if crowd_signals and any(crowd_signals):
        ownership, transfers = crowd_signals
        saved["crowd"] = {
            "ownershipSource": crowd.OWNERSHIP_SOURCE,
            "weights": [crowd.OWNERSHIP_WEIGHT, crowd.TRANSFER_WEIGHT],
            "players": {str(player_id): [round(ownership.get(player_id, 0.0), 3), round(transfers.get(player_id, 0.0), 3)]
                        for player_id in set(ownership) | set(transfers)},
        }
    if fpl_xp:
        saved["fplXp"] = {str(player_id): float(xp) for player_id, xp in fpl_xp.items() if xp not in (None, "")}
    storage.save_raw(model_forecast_name(gameweek), saved)


def load_model_forecasts(storage):
    """{gameweek: {player_id: xp}} for every saved week."""
    return {saved["gameweek"]: {int(player_id): xp for player_id, xp in saved["xp"].items()}
            for saved in storage.load_raws("model_forecast/")}


def load_fpl_forecasts(storage):
    """{gameweek: {player_id: FPL's xP}} for every saved week that kept it."""
    return {saved["gameweek"]: {int(player_id): xp for player_id, xp in saved["fplXp"].items()}
            for saved in storage.load_raws("model_forecast/") if saved.get("fplXp")}


def versus_fpl(pairs, fpl_forecasts, week_of):
    """Average miss per player-week for our xP, FPL's and a half-and-half blend, or None without FPL's.

    `pairs` is (player_id, our xp, points); `week_of` maps each pair's
    index to its gameweek. Only player-weeks with both forecasts count.
    """
    rows = [(xp, fpl_forecasts[week_of[index]][player_id], points)
            for index, (player_id, xp, points) in enumerate(pairs)
            if player_id in fpl_forecasts.get(week_of[index], {})]
    if not rows:
        return None
    count = len(rows)
    return {
        "count": count,
        "ours": round(sum(abs(ours - points) for ours, _, points in rows) / count, 2),
        "fpl": round(sum(abs(fpl - points) for _, fpl, points in rows) / count, 2),
        "blend": round(sum(abs((ours + fpl) / 2 - points) for ours, fpl, points in rows) / count, 2),
    }


def calibration(forecasts, stats_by_week, element_types, fpl_forecasts=None):
    """Average xP against average points by xP band and by position, or None without data.

    `forecasts` is {gameweek: {player_id: xp}}, `stats_by_week` is
    {gameweek: {player_id: week stats}} and `element_types` is
    {player_id: position number}. Only weeks with both are used.
    """
    found = [(week, player_id, xp, stats_by_week[week][player_id]["points"])
             for week, xps in forecasts.items() if week in stats_by_week
             for player_id, xp in xps.items() if player_id in stats_by_week[week]]
    if not found:
        return None
    pairs = [(player_id, xp, points) for _, player_id, xp, points in found]
    week_of = [week for week, _, _, _ in found]
    return {
        "weeks": sorted(week for week in forecasts if week in stats_by_week),
        "playerWeeks": len(pairs),
        "bands": [band_row(label, [(xp, points) for _, xp, points in pairs if low <= xp < high]) for label, low, high in XP_BANDS],
        "positions": position_rows(pairs, element_types),
        "versusFpl": versus_fpl(pairs, fpl_forecasts or {}, week_of),
    }


def band_row(label, xp_and_points):
    """One xP band: how many player-weeks, their average xP and average points."""
    return {"label": label, **averages(xp_and_points)}


def position_rows(pairs, element_types):
    """Average xP against points per position, for players the model gave POSITION_MIN_XP or more."""
    rows = []
    for position, name in rules.POSITION_NAMES.items():
        group = [(xp, points) for player_id, xp, points in pairs if element_types.get(player_id) == position and xp >= POSITION_MIN_XP]
        if group:
            rows.append({"position": name, **averages(group)})
    return rows


def averages(xp_and_points):
    """{"count", "xp", "points"}: averages rounded to two places, zeros for an empty group."""
    count = len(xp_and_points)
    if count == 0:
        return {"count": 0, "xp": 0, "points": 0}
    return {
        "count": count,
        "xp": round(sum(xp for xp, _ in xp_and_points) / count, 2),
        "points": round(sum(points for _, points in xp_and_points) / count, 2),
    }
