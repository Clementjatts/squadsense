# Season roadmap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A roadmap from the coming gameweek to GW38 that values later chip weeks on the squad you are likely to have, shows it on a Roadmap page, and can feed the five-week plan's keep values.

**Architecture:** New `jobs/squadsense/roadmap.py` builds windows, target squads, a projected squad per week, chip values on it and a chip week per half. `strategy.plan_and_chips` builds it once and, with `ROADMAP_KEEP_VALUES` on, uses its values for keep values. `snapshot.py` packs it as `roadmap`; `web/app/roadmap/page.tsx` shows it.

**Tech Stack:** Python 3 with PuLP/HiGHS (existing `pick_best_squad`), pytest; Next.js 16, React 19, TypeScript, plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-05-season-roadmap-design.md`

## Global Constraints

- Free tiers only; no new dependencies.
- Five-week windows that never cross the GW19/GW20 boundary.
- One projected change per week, biggest window-xP gain first, same position, budget and 3-per-club kept.
- `ROADMAP_KEEP_VALUES = False` until `plan_backtest` shows `strategy+roadmap` beats `strategy` by more than 30 real points per half.
- `STRATEGY_VERSION` goes to 11.
- Under about 20 extra seconds per team sync.
- Prices in tenths of a million. Snapshot shape changes go in `snapshot.py` and `web/lib/types.ts` together.
- Every comment, docstring, doc and commit message passes the humanizer checker. No em dashes. American English.

## Review Focus

1. Second half, all chips used in the first half: the second-half chips are still all available (they are a fresh set). Test in Task 2.
2. A chip already played this half: no roadmap pick for it in this half, but the next half still has one. Test in Task 2.
3. Coming week inside the second half (after GW20): only one half on the roadmap. Test in Task 1.
4. The window inside the five-week plan: the page shows the plan's decisions there, never the roadmap's. Test in Task 4.
5. No legal swap toward the target (club limit or budget): the projection stops, no crash. Test in Task 1.

## Builder's calls (made here)

- Pairing: only Bench Boost is paired with a Wildcard (Bench Boost 1-4 weeks after a Wildcard is valued on the Wildcard's squad). Free Hit after a Wildcard is left out: it rarely helps, since the Wildcard squad is already built for those weeks.
- Wildcard on the roadmap is valued as the target squad's lineup xP over five weeks minus the projected squads' lineup xP over the same weeks, which already includes the normal transfers, so no extra scaling.
- The chip backtest's kept-squad setup has no transfers, so a roadmap column there would test nothing the projection does. The plan backtest is the test.
- Prices for the projection: selling prices for today's squad, `now_cost` for everyone else.

---

### Task 1: Windows, target squads and the projected squad

**Files:**
- Create: `jobs/squadsense/roadmap.py`
- Modify: `jobs/squadsense/chips.py` (`chip_context` horizon runs to the last gameweek; extract `window_squad`)
- Test: `jobs/tests/test_roadmap.py`

**Interfaces:**
- Produces: `roadmap.windows(first_week: int, last_week: int, half_stops: list[int]) -> list[list[int]]`; `chips.window_squad(context, weeks: list[int]) -> list[int]`; `roadmap.project_squads(context, prices: dict[int, int], first_week: int, targets: dict[int, list[int]]) -> dict[int, list[int]]` where `targets` maps each week to its window's target squad.

- [ ] Write failing tests: `windows(15, 38, [19, 38]) == [[15..19],[20..24],[25..29],[30..34],[35..38]]`; `windows(22, 38, [19, 38])[0] == [22..26]`; a projection on a tiny made-up context swaps one player per week toward the target, highest gain first, keeps positions and budget, and stops when the only swap would break the club limit.
- [ ] Run `python -m pytest tests/test_roadmap.py -q`, expect failures.
- [ ] Implement; `wildcard_value` uses `window_squad`.
- [ ] Run the new tests and `tests/test_double_weeks.py`, expect passes.
- [ ] Commit.

### Task 2: Chip values on the projected squad and chip weeks per half

**Files:** Modify `jobs/squadsense/roadmap.py`; test `jobs/tests/test_roadmap.py`.

**Interfaces:**
- Consumes: Task 1.
- Produces: `roadmap.build_roadmap(bootstrap, squad_state, context, plan_end: int) -> Roadmap` where `Roadmap` is a dataclass with `windows: list[list[int]]`, `targets: dict[int, list[int]]` (by window start), `projected: dict[int, list[int]]`, `values: dict[str, dict[int, ChipValue]]` (weeks after `plan_end`, per chip still open in that week's half), `picks: dict[int, dict[str, int]]` (half stop to chip to week).
- `roadmap.pick_half_weeks(values, paired_bboost: dict[int, dict[int, float]]) -> dict[str, int]`: brute force over one week (or none) per chip, one chip per week, Bench Boost's gain replaced by `paired_bboost[wildcard_week][week]` when the Wildcard is 1-4 weeks earlier.

- [ ] Failing tests: Bench Boost in a later week uses the projected squad's bench, not today's; a paired Wildcard then Bench Boost beats two separate best weeks when the target bench is stronger; chips used in GW1-19 are open again from GW20; a chip played this half gets no pick in this half.
- [ ] Run, expect failures. Implement with `dataclasses.replace(context, squad_ids=...)` and the existing valuers. Run, expect passes. Commit.

### Task 3: Keep values from the roadmap behind a switch

**Files:** Modify `jobs/squadsense/strategy.py`, `jobs/squadsense/plan_backtest.py`; test `jobs/tests/test_roadmap.py`.

**Interfaces:**
- `strategy.ROADMAP_KEEP_VALUES: bool = False`. `strategy.plan_and_chips(...)` returns `(plan, values, decisions, source, season_roadmap)`; `cached_plan_and_chips` saves and returns the same five (roadmap stored as JSON through `roadmap.to_json` / `roadmap.from_json`).
- `plan_backtest.Settings.roadmap: bool | None`, wired through `SETTING_TARGETS` to `strategy.ROADMAP_KEEP_VALUES`; new manager `"strategy+roadmap"`.

- [ ] Failing test: with the switch on, `keep_values` gets the roadmap's later values (a roadmap that makes GW18 worth 20 gives a keep value of 18 for Bench Boost); with it off, keep values match today's.
- [ ] Implement, bump `STRATEGY_VERSION` to 11, update callers (`snapshot.py`, `plan_backtest.py`, tests). Run the full Python suite. Commit.

### Task 4: Roadmap in the snapshot

**Files:** Modify `jobs/squadsense/roadmap.py` (`roadmap_page`), `jobs/squadsense/snapshot.py`, `web/lib/types.ts`, regenerate `web/data/sample-snapshot.json` with `python -m tests.make_demo_snapshot`; test `jobs/tests/test_squadsense.py`.

**Interfaces:**
- `roadmap.roadmap_page(season_roadmap, decisions, chips_used, squad_state, bootstrap, fixtures) -> dict` with `weeks` (gameweek, half, quality, blanks, doubles, chip, source "plan" or "roadmap" or "played", gain), `halves` (start, stop, chipsLeft, picks with chip, week, gain, reason, nextBest), `windows` (weeks, out and in players with name, club, position, price, window xP, targetXp, projectedXp, todayXp, changesFromToday, topClubs).
- TypeScript `Roadmap` type on `Snapshot.roadmap` (nullable for old snapshots).

- [ ] Failing test: the sample sync's `roadmap.weeks` runs from the coming week to GW38, weeks inside the plan carry the plan's chips (source "plan"), later picks carry source "roadmap".
- [ ] Implement, run the suite, regenerate the demo snapshot, `npm run typecheck`. Commit.

### Task 5: Roadmap page

**Files:** Create `web/app/roadmap/page.tsx`, `web/components/roadmap/*.tsx`; modify `web/components/TopNav.tsx`, `web/components/BottomNav.tsx` (More), `web/app/chips/page.tsx` (link), `web/app/globals.css`, `web/lib/slim.ts` if needed.

- [ ] Load `frontend-design:frontend-design`. Build hero, the full-width GW strip split at GW19/20, window cards and half cards in the `bc-` style, rows that end together. Old snapshots without `roadmap` show a short "appears after the next sync" note.
- [ ] `npm run typecheck`, `npm test`, `npm run build`; check `/roadmap` at 1440 and 390 px in a headless browser on the demo snapshot.
- [ ] Commit.

### Task 6: Backtest, docs, PR

- [ ] Stage past-season data from the Mac scratch archive, run `python -m squadsense.plan_backtest --managers strategy,strategy+roadmap` per season in parallel.
- [ ] Write the results in `docs/backtest-results.md`; set `ROADMAP_KEEP_VALUES` by them.
- [ ] Time a sync on the demo data before and after; update CLAUDE.md.
- [ ] Humanizer checker on all new text; full Python suite, `npm test`, `npm run typecheck`, `npm run build`.
- [ ] Push, open the PR, ask Clement before merging.
