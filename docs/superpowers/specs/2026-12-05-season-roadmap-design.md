# Season roadmap to GW38: design

5 December 2026. Approach A, chosen by Clement in the project thread.

## Why

The chip strategy (`strategy.py`) already looks past the five-week plan: each chip's keep value is `PLAY_SHARE` (0.9) of its best week in the rest of the half. But those later weeks are valued with today's squad and no transfers. A Bench Boost in a late double gameweek is scored on a bench you will have sold by then, and a Triple Captain on today's captain. Weeks the five-week plan has set up look better than weeks it can't see, so in `plan_backtest` the strategy plays all four chips within about eight weeks of every half. Two blunter fixes, a margin on every chip and extra weight on doubles, both lost points.

Chips come in two sets: GW1-19 and GW20-38, and the first set expires after the GW19 deadline. After GW14 the first half has five weeks left, which the five-week plan already covers. So the roadmap mostly matters for the GW20 set, and Clement can't see that half anywhere today.

## Goals

1. A season roadmap from the coming week to GW38: for each half, the week each chip is pencilled in for, what it should add, and the blanks and doubles it is built around.
2. Squad targets by window: the squad the model would aim for in each block of weeks, and how many changes that is from today's squad.
3. Later chip weeks valued on the squad you are likely to have then, not today's. The five-week plan's keep values can then come from the roadmap.
4. A backtest of the roadmap's keep values against today's strategy.

## Non-goals

- A full-season transfer solver. Five weeks already take 80-110 seconds.
- Changing the transfer solver itself, the Wildcard margin or `PLAY_SHARE`.
- Predicting doubles before FPL announces them. The roadmap uses the fixtures FPL publishes.

## Anti-goals

- The roadmap must not change the live five-week plan unless the plan backtest says it wins by more than the noise level (about 30 points per half). If it doesn't, the page still ships with the switch off.
- The sync must not get noticeably slower: under about 20 extra seconds per team.
- No paid services or new data sources.

## Constraints

- Free tiers only. GitHub Actions runs the sync; the backtest runs on a dev machine.
- One chip strategy for every page: the roadmap never contradicts the five-week plan for weeks inside it. Inside the plan window the page shows the plan's decisions; the roadmap only fills in the weeks after it.
- Rules about squad shape, budget and club limits come from `rules.py` through `squad_builder.pick_best_squad`.
- Prices in tenths of a million; snapshot shape in `snapshot.py` and `web/lib/types.ts` together.

## Approaches considered

- A, target-squad roadmap (chosen): value later chip weeks on a projected squad that moves toward each window's target squad, and use those values for keep values. Cheap (a handful of squad picks), and it fixes the bias where it starts.
- B, full-season solver: one integer problem over every week left, with coarser later weeks. Closest to a true optimum, but likely too slow for the sync, and the 30-second solver limit already bites with chips.
- C, reserve rules (at most one chip in the first N weeks of a half): cheap but blunt. The margins retest of 22 November suggests rules like this don't beat noise.

## How it works (approach A)

### Horizon

xP for every player from the coming week to GW38, using `chips.horizon_expected_points` (the same player rates and fixture model, `later_week=True` after the first week). Weeks six or more ahead are marked "far", as the Chips page already does.

### Windows and target squads

The weeks left are split into windows of five, never crossing the GW19/GW20 boundary (for example GW15-19, GW20-24, GW25-29, GW30-34, GW35-38). For each window, the target squad is `pick_best_squad` on the window's discounted summed xP, within today's budget (selling prices plus bank), the same way `chips.wildcard_value` builds a squad.

### Projected squad by week

The squad you are likely to have in a later week: today's squad, moved toward that week's target one change per week since now (the normal free transfer), biggest gain first. A change swaps a player not in the target for one who is, in the same position, keeping the budget and the 3-per-club limit; if no legal swap is left, it stops. In the first week of each window the target changes, and the projection keeps moving from where it got to.

Builder's call: how "biggest gain" is measured (window xP gained per swap is the obvious choice), and whether the projection may bank a second transfer.

### Chip values on the roadmap

For each chip still available in each half, and each week after the five-week plan:

- Bench Boost: the projected squad's bench xP that week.
- Triple Captain: the projected squad's best captain's xP.
- Free Hit: best one-week squad minus the projected squad's lineup.
- Wildcard: the window's target squad minus the projected squad, over the five weeks from that week, scaled like `strategy.against_normal_transfers` (normal transfers close part of the gap; the share comes from the projection's own changes).

A Bench Boost or Free Hit in the week after a Wildcard uses the Wildcard's squad, so the roadmap can pair them (Wildcard then Bench Boost in a double). The second-half chips are planned the same way with all four available from GW20.

Chip weeks per half come from `chips.best_chip_weeks` (one chip per week). Builder's call: whether the Wildcard pairing is tried as a separate search over Wildcard weeks or folded into the per-week values.

### Feeding the five-week plan

`strategy.keep_values` today takes `values` built on today's squad. With the switch `ROADMAP_KEEP_VALUES` on, it takes the roadmap's values for weeks after the window instead: `PLAY_SHARE` of the chip's roadmap week, plus its margin, as now. Everything else in `plan_and_chips` stays the same. `STRATEGY_VERSION` goes up so saved plans are re-solved.

The switch starts off. It goes on only if the backtest below wins.

### Backtest

- `plan_backtest`: a new manager, `strategy+roadmap`, the full strategy with the switch on, against `strategy` over the six past halves. Real points per half after hits, chip weeks, hits, halves won. Over 30 points per half better: turn it on. Inside the noise: leave it off and say so in `docs/backtest-results.md`.
- `chip_backtest`: a "roadmap" column for Triple Captain and Bench Boost, next to planner, first double and hindsight. Doubles count as known only `DOUBLE_NOTICE_WEEKS` ahead, as the existing columns do.
- Both use only matches before each week, like the existing managers.

## Snapshot

A new `roadmap` field (types in `web/lib/types.ts`):

- `weeks`: GW(coming) to GW38, each with half, quality (near/far), blanks and doubles, and the chip pencilled in (from the plan for weeks inside it, from the roadmap after), with its expected gain.
- `halves`: for each half, chips left and the roadmap's pick per chip with week, gain and a one-line reason.
- `windows`: for each window, its weeks, the target squad (player ids, with the projected squad's changes listed as out and in), the window xP of target and projected squads, and the clubs with the best fixtures in it.

Player names and prices come from the snapshot the page already has.

## Page

A new Roadmap page at `/roadmap`, linked in the header after Chips (under More on phones), in the broadcast style the other pages use. Rows that end together, as the layout rule says:

- Hero: "Season roadmap", chips left per half, the next pencilled chip.
- Full-width strip GW(coming) to GW38, split at GW19/20: chip markers (played, planned by the five-week plan, pencilled by the roadmap), blank and double tags, near and far weeks.
- One card per window: target squad changes (out and in, with prices and window xP), how far today's squad is from the target, the clubs to aim for.
- One card per half: each chip's week, gain, reason, and how close the next-best week is.

The Chips page links to it. `frontend-design:frontend-design` is used for the page.

## Left to the builder

Window boundaries near GW38, how changes are ranked, the Wildcard pairing search, the exact card layout, and test cases. Each call is noted in the plan.

## Done means

- `roadmap.py` with tests (TDD), snapshot field and types, page, header link.
- Backtest numbers in `docs/backtest-results.md`, with the switch set by them.
- CLAUDE.md updated, humanizer checker passing on comments, docs and commit messages.
- A PR for Clement to review; no merge without his OK.
