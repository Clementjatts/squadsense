"""Predicted starting elevens for every club, from the minutes predictor.

Each club's eleven is its likeliest keeper plus its ten likeliest outfield
players, kept to a shape FPL allows (3-5 defenders, 2-5 midfielders, 1-3
forwards). The chance used is the one the xP model uses for the coming
gameweek: minutes.py's chance of 60+ minutes times FPL's injury flag.
So a flagged player drops out of the eleven by as much as his flag says.

FPL's positions don't always match where a player lines up (a wing-back
listed as a midfielder, say), so the formation is FPL's view of the
eleven, not a team sheet.
"""

from . import rules

# Outfield players shown under the eleven: the likeliest to start in place of someone in it.
BENCH_SIZE = 5
# A flagged player is listed as a doubt if he'd usually be this likely to start when fit.
DOUBT_MIN_FIT_START = 0.5
# FPL statuses for players who can't play for the club at all: unavailable (usually gone) and not in the competition.
GONE_STATUSES = ("u", "n")


def start_chance(rates):
    """His chance of playing 60+ minutes in the coming gameweek, after FPL's flag."""
    return rates.chance_60_minutes


def fits_shape(counts, position, slots_left):
    """Whether adding a player in `position` still leaves room to reach every position's minimum."""
    if counts[position] >= rules.MAX_STARTERS[position]:
        return False
    still_needed = sum(
        max(0, rules.MIN_STARTERS[other] - counts[other] - (1 if other == position else 0))
        for other in rules.MIN_STARTERS if other != rules.GOALKEEPER
    )
    return still_needed <= slots_left - 1


def predicted_eleven(players, rates_by_player):
    """The club's likeliest eleven, keeper first, then outfield players from likeliest down."""
    ranked = sorted(players, key=lambda player: start_chance(rates_by_player[player["id"]]), reverse=True)
    keepers = [player for player in ranked if player["element_type"] == rules.GOALKEEPER]
    eleven = keepers[:1]
    counts = {position: 0 for position in rules.MIN_STARTERS}
    slots_left = 10
    for player in ranked:
        position = player["element_type"]
        if slots_left and position != rules.GOALKEEPER and fits_shape(counts, position, slots_left):
            eleven.append(player)
            counts[position] += 1
            slots_left -= 1
    return eleven


def describe(player, rates, squad_ids):
    """One player's entry on the Lineups page."""
    return {
        "id": player["id"],
        "name": player["web_name"],
        "position": rules.POSITION_NAMES[player["element_type"]],
        "start": round(start_chance(rates), 2),
        "sub": round(rates.chance_under_60, 2),
        "news": player.get("news") or "",
        "mine": player["id"] in squad_ids,
    }


def is_doubt(player, rates):
    """A usual starter with an FPL flag: would start when fit, but might not be fit."""
    flagged = player.get("chance_of_playing_next_round") not in (None, 100)
    fit_start = rates.fit_chance_60 if rates.fit_chance_60 is not None else rates.chance_60_minutes
    return flagged and fit_start >= DOUBT_MIN_FIT_START


def describe_doubt(player, rates, squad_ids):
    """A doubt's entry: the start chance now, his chance when fit, and FPL's news."""
    entry = describe(player, rates, squad_ids)
    return {"id": entry["id"], "name": entry["name"], "position": entry["position"], "start": entry["start"],
            "fitStart": round(rates.fit_chance_60, 2), "news": entry["news"], "mine": entry["mine"]}


def formation(eleven):
    """Defenders, midfielders and forwards in the eleven, like "4-3-3"."""
    return "-".join(
        str(sum(1 for player in eleven if player["element_type"] == position))
        for position in (rules.DEFENDER, rules.MIDFIELDER, rules.FORWARD)
    )


def club_lineup(team_id, players, rates_by_player, squad_ids):
    """One club's predicted eleven, likeliest replacements, doubts and how settled the eleven is.

    `settled` is the eleven's average start chance: near 1 means the same
    players every week, lower means rotation or injuries make it a guess.
    """
    available = [player for player in players if player.get("status") not in GONE_STATUSES]
    eleven = predicted_eleven(available, rates_by_player)
    starter_ids = {player["id"] for player in eleven}
    rest = sorted((player for player in available if player["id"] not in starter_ids),
                  key=lambda player: start_chance(rates_by_player[player["id"]]), reverse=True)
    starters = [describe(player, rates_by_player[player["id"]], squad_ids) for player in eleven]
    return {
        "teamId": team_id,
        "formation": formation(eleven),
        "settled": round(sum(item["start"] for item in starters) / len(starters), 2) if starters else 0.0,
        "starters": starters,
        "bench": [describe(player, rates_by_player[player["id"]], squad_ids)
                  for player in rest if player["element_type"] != rules.GOALKEEPER][:BENCH_SIZE],
        "doubts": [describe_doubt(player, rates_by_player[player["id"]], squad_ids)
                   for player in available if is_doubt(player, rates_by_player[player["id"]])],
    }


def build_lineups(bootstrap, rates_by_player, squad_ids):
    """Every club's predicted lineup for the coming gameweek, in FPL's club order."""
    by_club = {}
    for player in bootstrap["elements"]:
        by_club.setdefault(player["team"], []).append(player)
    return [
        {"name": team["name"], "shortName": team["short_name"],
         **club_lineup(team["id"], by_club.get(team["id"], []), rates_by_player, set(squad_ids))}
        for team in bootstrap["teams"]
    ]
