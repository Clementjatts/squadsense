"""What the best managers in the whole game do: the overall top 1,000 and 5,000.

Once per gameweek, after the deadline, this job reads the first 5,000
teams of FPL's overall league and each team's picks for that gameweek,
and saves only the totals for each tier (top 1,000 and top 5,000) as
raw `top_managers/{gw}`:

- per player: how many teams own, start and captain him, and his
  effective ownership (captain 2, starter 1) for a normal week and for
  this week (Triple Captain 3, the bench with Bench Boost),
- chips played, average hits and the table's points at the tier's edge,
- the most popular transfers in and out, found by comparing each team
  with its own squad the week before.

So that comparison works, each team's 15 player ids and chip are saved
as raw `top_picks/{gw}`. Teams new to the top 5,000 have the previous
week's picks fetched. The first run has no earlier list, so it has no
transfers.

At one request a second the full run takes about 100 minutes, so it runs
from its own workflow (.github/workflows/top-managers.yml), not the sync:

    python -m squadsense.top_managers
    python -m squadsense.top_managers --force   # read this week again

The team sync reads the saved totals once (load_latest) and turns them
into the snapshot's `topManagers` (summary) and the Live page's
ownership (live_ownership).
"""

import argparse
import logging
from collections import Counter
from datetime import datetime, timezone

from .fpl_client import FplApiError, FplClient

log = logging.getLogger("squadsense.top_managers")

OVERALL_LEAGUE_ID = 314  # FPL's "Overall" league: every team in the game
TIERS = (1000, 5000)  # teams in each tier, in table order
TIER_LABELS = {1000: "Top 1k", 5000: "Top 5k"}
STARTING_POSITIONS = 11  # FPL lists the starting eleven in positions 1 to 11
EXPOSURE_SHOWN = 6  # players in each of "Costing you" and "Gaining you"
OWNED_SHOWN = 13  # most owned players listed per tier: as tall as the captains and chips cards beside it
CAPTAINS_SHOWN = 8  # most captained players listed per tier
TRANSFERS_SHOWN = 10  # most bought and most sold players listed per tier
LIVE_MIN_SHARE = 0.005  # players under half a percent effective ownership are left off the Live page


def saved_name(gameweek):
    """The cache name of one gameweek's totals."""
    return f"top_managers/{gameweek}"


def picks_name(gameweek):
    """The cache name of one gameweek's compact pick lists."""
    return f"top_picks/{gameweek}"


def current_gameweek(bootstrap):
    """The gameweek whose deadline passed most recently, or None before the season starts."""
    return next((event["id"] for event in bootstrap["events"] if event.get("is_current")), None)


def top_rows(client, limit):
    """The first `limit` rows of the overall table, in order.

    The tier is decided by place in the table, not by rank, since tied
    teams share a rank and a rank cut would let more than `limit` in.
    """
    rows, page = [], 1
    while len(rows) < limit:
        standings = client.league_standings(OVERALL_LEAGUE_ID, page)["standings"]
        rows += standings["results"]
        if not standings["has_next"]:
            break
        page += 1
    return rows[:limit]


def normal_multiplier(pick):
    """How many times a player scores in a normal week: 2 as captain, 1 starting, 0 on the bench."""
    if pick["position"] > STARTING_POSITIONS:
        return 0
    return 2 if pick["is_captain"] else 1


def live_multiplier(pick, chip):
    """How many times he scores this week: Triple Captain makes the captain 3, Bench Boost plays the bench."""
    if pick["position"] > STARTING_POSITIONS:
        return 1 if chip == "bboost" else 0
    if pick["is_captain"]:
        return 3 if chip == "3xc" else 2
    return 1


def compact(team_picks):
    """The part of a team's picks the next week's transfers need: its 15 ids and its chip."""
    return {"ids": [pick["element"] for pick in team_picks["picks"]], "chip": team_picks.get("active_chip")}


def team_transfers(current, previous):
    """(players in, players out) between a team's previous squad and this one, or None if a Free Hit hides them."""
    if previous is None or "freehit" in (current["chip"], previous["chip"]):
        return None
    now, before = set(current["ids"]), set(previous["ids"])
    return now - before, before - now


def tier_totals(picks_by_entry, previous):
    """The saved totals for one tier.

    `picks_by_entry` is {entry: picks response} for the tier's teams FPL
    sent, and `previous` is {entry: compact picks} from the week before.
    Each player's list is [owned, started, captained, normal-week
    effective ownership, this week's effective ownership], all counts of
    teams; a Free Hit team is left out of the normal week (its squad is
    gone next week) and of transfers.
    """
    players = {}
    chips, bought, sold = Counter(), Counter(), Counter()
    normal_teams = transfer_teams = 0
    hits = 0
    for entry, team in picks_by_entry.items():
        chip = team.get("active_chip")
        normal = chip != "freehit"
        normal_teams += normal
        hits += (team.get("entry_history") or {}).get("event_transfers_cost", 0)
        if chip:
            chips[chip] += 1
        for pick in team["picks"]:
            line = players.setdefault(pick["element"], [0, 0, 0, 0, 0])
            line[0] += 1
            line[1] += pick["position"] <= STARTING_POSITIONS
            line[2] += pick["is_captain"]
            line[3] += normal_multiplier(pick) if normal else 0
            line[4] += live_multiplier(pick, chip)
        moves = team_transfers(compact(team), previous.get(entry))
        if moves is not None:
            transfer_teams += 1
            bought.update(moves[0])
            sold.update(moves[1])
    teams = len(picks_by_entry)
    return {
        "teams": teams, "normalTeams": normal_teams, "hits": round(hits / teams, 2) if teams else 0.0,
        "chips": dict(chips), "players": players,
        "transferTeams": transfer_teams, "transfersIn": dict(bought), "transfersOut": dict(sold),
    }


def with_text_keys(totals):
    """The totals as JSON keeps them, with player ids as text, so a fresh run and a saved row look the same."""
    return {
        **totals,
        "players": {str(player): line for player, line in totals["players"].items()},
        "transfersIn": {str(player): count for player, count in totals["transfersIn"].items()},
        "transfersOut": {str(player): count for player, count in totals["transfersOut"].items()},
    }


def fetch_picks(client, entries, gameweek):
    """{entry: picks} for each team FPL sends; a team it can't send (deleted, say) is logged and skipped."""
    found = {}
    for count, entry in enumerate(entries, start=1):
        try:
            found[entry] = client.entry_picks(entry, gameweek)
        except FplApiError as error:
            log.warning("No GW%d picks for team %d, skipped: %s", gameweek, entry, error)
        if count % 500 == 0:
            log.info("GW%d picks: %d of %d teams read", gameweek, count, len(entries))
    return found


def previous_squads(client, storage, entries, gameweek):
    """{entry: compact picks} for the week before `gameweek`, or {} if there's no saved list to start from.

    Teams that weren't in last week's list (new to the top 5,000) have
    their previous picks fetched, so every team's transfers can be read.
    """
    saved = storage.load_raw(picks_name(gameweek - 1))
    if saved is None:
        log.info("No GW%d pick lists saved, so GW%d has no transfers", gameweek - 1, gameweek)
        return {}
    squads = {int(entry): squad for entry, squad in saved.items()}
    newcomers = [entry for entry in entries if entry not in squads]
    log.info("Fetching GW%d picks for %d teams new to the list", gameweek - 1, len(newcomers))
    squads.update({entry: compact(team) for entry, team in fetch_picks(client, newcomers, gameweek - 1).items()})
    return squads


def run(client, storage, force=False):
    """Reads this gameweek's top managers and saves the totals. Returns them, or None if there was nothing to do.

    Nothing is fetched when the week is already saved, unless `force`.
    """
    gameweek = current_gameweek(client.bootstrap())
    if gameweek is None:
        log.info("No gameweek has started yet")
        return None
    if not force and storage.load_raw(saved_name(gameweek)) is not None:
        log.info("GW%d top managers already saved", gameweek)
        return None

    started = datetime.now(timezone.utc)
    rows = top_rows(client, max(TIERS))
    entries = [row["entry"] for row in rows]
    current = fetch_picks(client, entries, gameweek)
    previous = previous_squads(client, storage, list(current), gameweek)

    record = {"gameweek": gameweek, "fetchedAt": started.isoformat(), "tiers": {}, "cutoffs": {}}
    for size in TIERS:
        tier_entries = entries[:size]
        record["tiers"][str(size)] = with_text_keys(tier_totals({entry: current[entry] for entry in tier_entries if entry in current}, previous))
        if len(rows) >= size:
            record["cutoffs"][str(size)] = rows[size - 1]["total"]
    storage.save_raw(picks_name(gameweek), {str(entry): compact(team) for entry, team in current.items()})
    storage.save_raw(saved_name(gameweek), record)
    log.info("GW%d top managers saved: %d teams read in %.0f minutes", gameweek, len(current),
             (datetime.now(timezone.utc) - started).total_seconds() / 60)
    return record


def load_latest(storage, current_week):
    """The newest saved totals: this gameweek's, or last week's while this week's run hasn't finished. None if neither."""
    for gameweek in (current_week, current_week - 1):
        saved = storage.load_raw(saved_name(gameweek))
        if saved is not None:
            return saved
    return None


def share(count, teams):
    """A count of teams as a share from 0 to 1, rounded for the snapshot."""
    return round(count / teams, 3) if teams else 0.0


def exposure(players, normal_teams, my_multipliers, next_xp):
    """Where your planned team differs from the tier, for the coming week.

    Each player's swing is (your multiplier minus the tier's normal-week
    effective ownership) times his xP for the coming week: what he's
    expected to gain (+) or cost (-) you against the average top manager.
    Returns {"swing" (all players added up), "costing", "gaining"}.
    """
    lines = []
    for player in set(players) | {player for player, multiplier in my_multipliers.items() if multiplier}:
        owned, _, captained, eo_normal, _ = players.get(player, [0, 0, 0, 0, 0])
        eo = eo_normal / normal_teams if normal_teams else 0.0
        mine, xp = my_multipliers.get(player, 0), next_xp(player)
        lines.append({"playerId": player, "owned": share(owned, normal_teams), "captained": share(captained, normal_teams),
                      "eo": round(eo, 3), "mine": mine, "xp": round(xp, 2), "swing": round((mine - eo) * xp, 2)})
    return {
        "swing": round(sum(line["swing"] for line in lines), 1),
        "costing": sorted((line for line in lines if line["swing"] < -0.05), key=lambda line: line["swing"])[:EXPOSURE_SHOWN],
        "gaining": sorted((line for line in lines if line["swing"] > 0.05), key=lambda line: -line["swing"])[:EXPOSURE_SHOWN],
    }


def ranked(counts, teams, shown, my_multipliers):
    """The `shown` players with the highest counts, as {playerId, share, mine}."""
    top = sorted(counts.items(), key=lambda item: (-item[1], item[0]))[:shown]
    return [{"playerId": player, "share": share(count, teams), "mine": my_multipliers.get(player, 0)} for player, count in top]


def tier_summary(size, totals, cutoff, my_multipliers, next_xp):
    """One tier for the snapshot: your exposure, most owned, captains, chips and transfers."""
    players = {int(player): line for player, line in totals["players"].items()}
    teams = totals["teams"]
    return {
        "key": f"{size // 1000}k", "label": TIER_LABELS.get(size, f"Top {size}"), "teams": teams, "cutoff": cutoff, "hits": totals["hits"],
        **exposure(players, totals["normalTeams"], my_multipliers, next_xp),
        "owned": ranked({player: line[0] for player, line in players.items()}, teams, OWNED_SHOWN, my_multipliers),
        "captains": ranked({player: line[2] for player, line in players.items() if line[2]}, teams, CAPTAINS_SHOWN, my_multipliers),
        "chips": {chip: share(count, teams) for chip, count in totals["chips"].items()},
        "transferTeams": totals["transferTeams"],
        "transfersIn": ranked({int(player): count for player, count in totals["transfersIn"].items()}, totals["transferTeams"], TRANSFERS_SHOWN, my_multipliers),
        "transfersOut": ranked({int(player): count for player, count in totals["transfersOut"].items()}, totals["transferTeams"], TRANSFERS_SHOWN, my_multipliers),
    }


def summary(saved, my_multipliers, next_xp):
    """The snapshot's `topManagers`, or None when no week has been read yet.

    `my_multipliers` is {player: 1 starting, 2 captain} from the plan's
    coming week, and `next_xp(player)` his xP for that week. The tiers'
    picks are from the last deadline, since the coming week's stay hidden
    until its own.
    """
    if saved is None:
        return None
    tiers = [tier_summary(int(size), totals, saved["cutoffs"].get(size), my_multipliers, next_xp)
             for size, totals in sorted(saved["tiers"].items(), key=lambda item: int(item[0]))]
    return {"gameweek": saved["gameweek"], "fetchedAt": saved["fetchedAt"], "tiers": tiers}


def players_mentioned(top):
    """Every player id the snapshot's `topManagers` names, so their names and clubs go in the snapshot."""
    if top is None:
        return set()
    found = set()
    for tier in top["tiers"]:
        for key in ("costing", "gaining", "owned", "captains", "transfersIn", "transfersOut"):
            found.update(line["playerId"] for line in tier[key])
    return found


def live_ownership(saved, gameweek):
    """Each tier's effective ownership this week, for the Live page, or [] unless `saved` is that gameweek's.

    Shares under LIVE_MIN_SHARE are left out to keep the snapshot small.
    """
    if saved is None or saved["gameweek"] != gameweek:
        return []
    found = []
    for size, totals in sorted(saved["tiers"].items(), key=lambda item: int(item[0])):
        teams = totals["teams"]
        eo = {player: share(line[4], teams) for player, line in totals["players"].items() if teams and line[4] / teams >= LIVE_MIN_SHARE}
        found.append({"key": f"{int(size) // 1000}k", "label": TIER_LABELS.get(int(size), f"Top {size}"), "teams": teams, "hits": totals["hits"], "eo": eo})
    return found


def main():
    """Command-line entry point: read this gameweek's top managers once."""
    from .sync import choose_storage  # imported here because the sync imports this module

    parser = argparse.ArgumentParser(description="Save what the overall top 1k and 5k FPL managers own, captain, chip and transfer.")
    parser.add_argument("--force", action="store_true", help="Read this gameweek again even if it's saved")
    parser.add_argument("--local-folder", default=".data", help="Folder for local runs without Postgres")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # one line per request would bury the progress lines
    run(FplClient(), choose_storage(args.local_folder), force=args.force)


if __name__ == "__main__":
    main()
