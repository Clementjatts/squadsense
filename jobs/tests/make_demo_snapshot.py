"""Rebuilds web/data/sample-snapshot.json from the made-up sample data.

Run this from the jobs/ folder after changing the model, so the website's
demo mode shows the new numbers:

    python -m tests.make_demo_snapshot
"""

import json
import os
import random
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from squadsense.fpl_client import FplClient
from squadsense.price_forecast import DAYS_BEFORE_SHOWN
from squadsense.storage import FileStorage, price_snapshot_row
from squadsense.top_managers import saved_name, tier_totals, with_text_keys
from squadsense.sync import run
from tests.sample_data import CURRENT_WEEK, TEAM_ID, FakeHttpClient, build_sample

OUTPUT_PATH = Path(__file__).resolve().parents[2] / "web" / "data" / "sample-snapshot.json"


# How long each demo player's progress took to build up to today's figure.
DEMO_BUILD_UP_HOURS = 48

# Made-up top managers: the "top 1k" is the first DEMO_TOP_TEAMS[0] teams, the "top 5k" all of them.
DEMO_TOP_TEAMS = (40, 200)
SQUAD_SHAPE = {1: 2, 2: 5, 3: 5, 4: 3}  # keepers, defenders, midfielders and forwards in a squad
DEMO_CHIPS = {7: "3xc", 13: "bboost", 29: "freehit", 41: "wildcard"}  # every Nth team plays this chip


def seed_price_history(folder, bootstrap):
    """Writes a made-up week of price rows so demo mode shows "Our forecast".

    Each player's progress climbs in a straight line over the last
    DEMO_BUILD_UP_HOURS to his sample figure, one row every 2 hours, and
    sits at 0 before that.
    """
    now = datetime.now(timezone.utc)
    with (Path(folder) / "price_snapshots.jsonl").open("w") as log_file:
        for hours_ago in range((DAYS_BEFORE_SHOWN + 1) * 24, 0, -2):
            for player in bootstrap["elements"]:
                current = float(player["price_change_percent"])
                progress = current * max(0.0, 1 - hours_ago / DEMO_BUILD_UP_HOURS)
                row = price_snapshot_row({**player, "price_change_percent": f"{progress:.1f}"}, now - timedelta(hours=hours_ago))
                log_file.write(json.dumps(row, default=str) + "\n")


def demo_team(rng, players, team_number):
    """One made-up top manager's picks: a legal squad shape, the season's best scorers picked most often."""
    squad = []
    for position, count in SQUAD_SHAPE.items():
        pool = [player for player in players if player["element_type"] == position]
        weights = [max(player["total_points"], 1) ** 2 for player in pool]
        chosen = set()
        while len(chosen) < count:
            chosen.add(rng.choices(pool, weights)[0]["id"])
        squad += sorted(chosen, key=lambda player_id: -players[player_id - 1]["total_points"])
    keepers, defenders, midfielders, forwards = squad[:2], squad[2:7], squad[7:12], squad[12:]
    starters = keepers[:1] + defenders[:4] + midfielders[:4] + forwards[:2]
    bench = keepers[1:] + [defenders[4], midfielders[4], forwards[2]]
    captain = max(starters, key=lambda player_id: players[player_id - 1]["total_points"] * rng.uniform(0.6, 1.0))
    chip = next((chip for every, chip in DEMO_CHIPS.items() if team_number % every == 0), None)
    picks = [{"element": player_id, "position": slot + 1, "is_captain": player_id == captain} for slot, player_id in enumerate(starters + bench)]
    return {"picks": picks, "active_chip": chip, "entry_history": {"event_transfers_cost": 4 if team_number % 9 == 0 else 0}}


def seed_top_managers(folder, bootstrap):
    """Writes made-up top managers for this week, with transfers against made-up squads from last week, for demo mode."""
    rng = random.Random(11)
    players = bootstrap["elements"]
    teams = {number: demo_team(rng, players, number) for number in range(1, DEMO_TOP_TEAMS[-1] + 1)}
    previous = {number: demo_team(rng, players, number + 1) for number in teams}
    previous = {number: {"ids": [pick["element"] for pick in team["picks"]], "chip": None} for number, team in previous.items()}
    tiers = {str(size * 25): with_text_keys(tier_totals({number: teams[number] for number in range(1, size + 1)}, previous)) for size in DEMO_TOP_TEAMS}
    FileStorage(folder).save_raw(saved_name(CURRENT_WEEK), {"gameweek": CURRENT_WEEK, "fetchedAt": datetime.now(timezone.utc).isoformat(),
                                                "tiers": tiers, "cutoffs": {"1000": 1012, "5000": 968}})


def main():
    # Make sure a real database setting can't sneak sample data into Supabase.
    os.environ.pop("DATABASE_URL", None)
    client = FplClient(min_seconds_between_requests=0, http_client=FakeHttpClient(build_sample()))
    with tempfile.TemporaryDirectory() as scratch_folder:
        seed_price_history(scratch_folder, build_sample()["bootstrap-static/"])
        seed_top_managers(scratch_folder, build_sample()["bootstrap-static/"])
        run(TEAM_ID, False, scratch_folder, OUTPUT_PATH, client=client)
    print(f"Wrote {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
