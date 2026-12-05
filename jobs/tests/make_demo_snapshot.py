"""Rebuilds web/data/sample-snapshot.json from the made-up sample data.

Run this from the jobs/ folder after changing the model, so the website's
demo mode shows the new numbers:

    python -m tests.make_demo_snapshot
"""

import json
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from squadsense.fpl_client import FplClient
from squadsense.price_forecast import DAYS_BEFORE_SHOWN
from squadsense.storage import price_snapshot_row
from squadsense.sync import run
from tests.sample_data import TEAM_ID, FakeHttpClient, build_sample

OUTPUT_PATH = Path(__file__).resolve().parents[2] / "web" / "data" / "sample-snapshot.json"


# How long each demo player's progress took to build up to today's figure.
DEMO_BUILD_UP_HOURS = 48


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


def main():
    # Make sure a real database setting can't sneak sample data into Supabase.
    os.environ.pop("DATABASE_URL", None)
    client = FplClient(min_seconds_between_requests=0, http_client=FakeHttpClient(build_sample()))
    with tempfile.TemporaryDirectory() as scratch_folder:
        seed_price_history(scratch_folder, build_sample()["bootstrap-static/"])
        run(TEAM_ID, False, scratch_folder, OUTPUT_PATH, client=client)
    print(f"Wrote {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
