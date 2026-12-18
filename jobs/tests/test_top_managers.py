"""Tests for the top managers job: what the overall top 1k and 5k own, captain, chip and transfer.

Run from the jobs/ folder with:  python -m pytest tests/test_top_managers.py
"""

from squadsense import top_managers
from squadsense.fpl_client import FplApiError
from squadsense.storage import FileStorage


def picks(starters, captain, bench=(), chip=None, hits=0):
    """One team's picks response: `starters` in positions 1 to 11, `bench` after them."""
    rows = [{"element": player, "position": slot + 1, "is_captain": player == captain} for slot, player in enumerate(starters)]
    rows += [{"element": player, "position": 12 + slot, "is_captain": False} for slot, player in enumerate(bench)]
    return {"picks": rows, "active_chip": chip, "entry_history": {"event_transfers_cost": hits}}


def test_captains_count_twice_and_triple_captains_three_times_this_week():
    totals = top_managers.tier_totals({1: picks([1, 2], captain=1), 2: picks([1, 3], captain=1, chip="3xc")}, {})
    owned, started, captained, eo_normal, eo_live = totals["players"][1]
    assert (owned, started, captained) == (2, 2, 2)
    assert eo_normal == 4  # a Triple Captain is read as a normal week
    assert eo_live == 5  # but this week it scores three times


def test_the_bench_only_counts_this_week_with_bench_boost():
    totals = top_managers.tier_totals({1: picks([1], captain=1, bench=[9]), 2: picks([1], captain=1, bench=[9], chip="bboost")}, {})
    assert totals["players"][9] == [2, 0, 0, 0, 1]
    assert totals["chips"] == {"bboost": 1}


def test_free_hit_teams_are_left_out_of_normal_week_ownership():
    totals = top_managers.tier_totals({1: picks([1], captain=1), 2: picks([5], captain=5, chip="freehit")}, {})
    assert totals["normalTeams"] == 1
    assert totals["players"][5] == [1, 1, 1, 0, 2]


def test_transfers_compare_each_team_with_its_own_previous_squad():
    previous = {1: {"ids": [1, 2, 3], "chip": None}, 2: {"ids": [1, 2, 3], "chip": "freehit"}}
    current = {1: picks([1, 2, 4], captain=1), 2: picks([1, 2, 5], captain=1), 3: picks([1, 2, 6], captain=1)}
    totals = top_managers.tier_totals(current, previous)
    assert totals["transferTeams"] == 1  # team 2 played Free Hit last week, team 3 has no previous squad
    assert totals["transfersIn"] == {4: 1} and totals["transfersOut"] == {3: 1}


def test_average_hits_are_kept():
    totals = top_managers.tier_totals({1: picks([1], captain=1, hits=4), 2: picks([1], captain=1)}, {})
    assert totals["hits"] == 2.0 and totals["teams"] == 2


class FakeOverallClient:
    """Answers the overall table (3 teams a page here), picks and bootstrap, and counts requests."""

    def __init__(self, teams=8, missing=(), gameweek=16):
        self.teams, self.missing, self.gameweek = teams, set(missing), gameweek
        self.requests = 0

    def bootstrap(self):
        self.requests += 1
        return {"events": [{"id": self.gameweek, "is_current": True}]}

    def league_standings(self, league_id, page=1):
        self.requests += 1
        assert league_id == top_managers.OVERALL_LEAGUE_ID
        first = (page - 1) * 3 + 1
        entries = range(first, min(first + 3, self.teams + 1))
        # Ranks 2 and 3 are tied, so rank numbers alone can't decide a tier.
        rows = [{"entry": entry, "rank": 2 if entry == 3 else entry, "total": 1000 - entry} for entry in entries]
        return {"standings": {"has_next": first + 3 <= self.teams, "results": rows}}

    def entry_picks(self, entry, gameweek):
        self.requests += 1
        if entry in self.missing:
            raise FplApiError("404")
        return picks([entry, 100], captain=100)


def test_the_tier_is_the_first_rows_of_the_table_even_with_tied_ranks():
    client = FakeOverallClient(teams=8)
    rows = top_managers.top_rows(client, 4)
    assert [row["entry"] for row in rows] == [1, 2, 3, 4]
    assert client.requests == 2  # pages 1 and 2 only


def test_a_run_saves_both_tiers_and_skips_teams_fpl_cannot_send(tmp_path, monkeypatch):
    monkeypatch.setattr(top_managers, "TIERS", (2, 5))
    storage = FileStorage(tmp_path)
    saved = top_managers.run(FakeOverallClient(teams=8, missing={2}), storage)
    assert saved["gameweek"] == 16
    assert saved["tiers"]["2"]["teams"] == 1 and saved["tiers"]["5"]["teams"] == 4
    assert saved["cutoffs"] == {"2": 998, "5": 995}
    assert storage.load_raw("top_managers/16") == saved
    assert set(storage.load_raw("top_picks/16")) == {"1", "3", "4", "5"}


def test_a_week_already_saved_makes_no_more_requests(tmp_path, monkeypatch):
    monkeypatch.setattr(top_managers, "TIERS", (2, 5))
    storage = FileStorage(tmp_path)
    top_managers.run(FakeOverallClient(), storage)
    again = FakeOverallClient()
    assert top_managers.run(again, storage) is None
    assert again.requests == 1  # bootstrap only


def test_the_next_week_reads_transfers_and_fetches_newcomers_previous_squads(tmp_path, monkeypatch):
    monkeypatch.setattr(top_managers, "TIERS", (2, 3))
    storage = FileStorage(tmp_path)
    storage.save_raw("top_picks/15", {"1": {"ids": [1, 99], "chip": None}})
    saved = top_managers.run(FakeOverallClient(teams=3, gameweek=16), storage)
    tier = saved["tiers"]["3"]
    # Team 1 swapped 99 for 100 again; teams 2 and 3 had their GW15 picks fetched, which match.
    assert tier["transferTeams"] == 3
    assert tier["transfersIn"] == {"100": 1} and tier["transfersOut"] == {"99": 1}


def test_latest_falls_back_to_last_week_and_none_without_any(tmp_path):
    storage = FileStorage(tmp_path)
    assert top_managers.load_latest(storage, 17) is None
    storage.save_raw("top_managers/16", {"gameweek": 16})
    assert top_managers.load_latest(storage, 17) == {"gameweek": 16}
