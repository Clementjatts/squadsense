# Top managers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace mini-leagues everywhere with what the overall top 1k and top 5k managers own, captain, chip and transfer, against your plan.

**Architecture:** A weekly job (`top_managers.py`, its own workflow) saves per-tier totals as raw `top_managers/{gw}`. The team sync reads the latest row once and builds `topManagers` in the snapshot and per-tier ownership in `livePicks`. The website shows them on `/top`, Live and Chips.

**Tech Stack:** Python 3 (pytest), Next.js 16, TypeScript, plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-18-top-managers-design.md`

## Global Constraints

- FPL requests one a second (the existing `FplClient`). Overall league id 314, 50 teams a page.
- Tiers are 1,000 and 5,000 teams, by order in the overall table.
- Only totals reach the snapshot; the website never reads per-team rows.
- No em dashes, American English, every function commented, copy passes the humanizer checker.

## Review Focus

- A team whose picks FPL can't send (deleted team, 404): skipped, counted out of "teams read", never fails the run.
- The job runs again for a gameweek already saved: it exits after one read, without requests to FPL.
- No `top_managers/` row yet (new season, before the first run): the snapshot has `topManagers: null` and every page shows a plain "not read yet" note.
- A team that played Free Hit this week or last: left out of transfers and of normal-week ownership.
- Tied ranks around 1,000 and 5,000: the tier is the first 1,000 or 5,000 rows, never more.

---

### Task 1: Move your own picks cache out of leagues.py

**Files:** Create `jobs/squadsense/team_picks.py` (`cached_picks`, `final_picks`, unchanged). Modify `sync.py`, `tests/test_review_checks.py`.

- [ ] Move both functions, point the sync and tests at `team_picks`, run `pytest tests/test_review_checks.py`, commit.

### Task 2: The weekly top managers job

**Files:** Create `jobs/squadsense/top_managers.py`, `jobs/tests/test_top_managers.py`, `.github/workflows/top-managers.yml`. Modify `storage.py` (prune `top_picks/{gw}` older than 2 weeks).

**Produces:**
- `top_entries(client, limit) -> list[int]`: overall table pages until `limit` rows.
- `tier_totals(picks: list[dict], previous: dict[int, dict]) -> dict`: `{"teams", "hits", "chips": {chip: n}, "players": {id: [owned, started, captained, eoNormal, eoLive]}, "normalTeams", "transfersIn": {id: n}, "transfersOut": {id: n}, "transferTeams"}`.
- `run(client, storage) -> dict | None`: saves `top_managers/{gw}` (`{"gameweek", "fetchedAt", "tiers": {"1000": totals, "5000": totals}, "cutoffs": {"1000": points, "5000": points}}`) and `top_picks/{gw}`, or returns None when the week is already saved.

- [ ] Tests: captain counts 2 and Triple Captain 3 in eoLive; bench counts in eoLive only with Bench Boost; Free Hit teams left out of eoNormal and transfers; transfers compare a team with its own previous picks; paging stops at the limit with tied ranks; a second run for the same week makes no FPL requests; a team that 404s is skipped.
- [ ] Implement, run `pytest tests/test_top_managers.py`, commit.

### Task 3: Snapshot and sync use top managers, leagues removed

**Files:** Modify `snapshot.py`, `sync.py`, `chips.py`, `tests/sample_data.py`, `tests/make_demo_snapshot.py`, `tests/test_squadsense.py`, `.github/workflows/sync.yml`. Delete `leagues.py`, `tests/test_exposure.py`, `tests/test_league_sample.py`.

**Produces:** snapshot `topManagers: {gameweek, fetchedAt, tiers: [{key: "1k"|"5k", label, teams, cutoff, hits, swing, costing, gaining, owned, captains, chips, transfersIn, transfersOut, transferTeams}]} | null` (lines carry `playerId`, shares 0 to 1, `eo`, `mine`, `xp`, `swing`); `livePicks.top: [{key, label, teams, eo: {id: eoLive share}}]`; `chipPlan.topChips: [{key, label, teams, played: {chip: share}}]`.

- [ ] Tests: snapshot from sample data with a saved `top_managers` row has both tiers and exposure; without one it's null; the old league tests go.
- [ ] Implement, run the full suite, regenerate demo data, commit.

### Task 4: Website

**Files:** Create `web/app/top/page.tsx`, `web/components/top/*`, `web/lib/topManagers.ts`, `web/tests/topManagers.test.mts`. Modify `types.ts`, `slim.ts`, nav, `LiveView.tsx`, `/api/live`, `lib/live.ts`, `app/chips/page.tsx`, login copy, `next.config.mjs` (`/leagues` to `/top`). Delete `app/leagues`, `LeaguesView.tsx`, `components/leagues/*`, `RivalChipsCard.tsx`, `/api/teams`, `lib/rivalTeam.ts`, `lib/leagueTable.ts` and their tests.

- [ ] Tests for the pure helpers (tier pick, live swing, average live points), then the page, typecheck, `npm test`, build, screenshots at 1440 px and 390 px, commit.

### Task 5: Docs and PR

- [ ] CLAUDE.md, README, humanizer checker on new prose, open the PR.
