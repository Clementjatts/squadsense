# Top managers instead of mini-leagues

Approved by Clement on 18 December 2026 ("go" on the plan in the project thread).

## Why

Clement plays to score the most points each week and ignores league tables (he joined in GW11 and sits at the bottom of every mini-league). His mini-leagues tell him nothing useful. What the best managers in the whole game own, captain, chip and buy does: it is a check on the Planner, and it shows which of his picks are real differentials, which he wants to be careful with.

## Goals

- A "Top managers" page in place of Leagues, with a Top 1k / Top 5k switch: where your planned eleven and captain differ from their effective ownership (with the expected points swing), most owned players, captaincy, chips played and the most popular transfers in and out.
- Mini-leagues gone from every part of the site: the Leagues page, the rival team panel, Live's league tables and league position, the Chips page's rivals' chips, the nav, the sign-in text, the sync and the `SQUADSENSE_LEAGUES` setting.
- Live: the league tables become effective ownership in the top 1k and 5k against yours, live. The league position tile becomes the top 5k's live average.
- Chips: the rivals' chips card becomes the chips the top managers played this gameweek.

## Non-goals

- No live rank or live table for the top managers.
- No chips-left counts for the top managers (that needs a history request per team).
- Nothing about the model, the plan or the Planner changes.

## Constraints

- Free only, FPL's public API, one request a second.
- Supabase egress: store totals per gameweek, never one row per team the website reads. Pages read the totals through the snapshot.

## Approaches

1. Every team in the top 5k each gameweek (chosen). FPL's overall league (id 314) lists 50 teams a page, so about 100 pages, then 5,000 picks requests: about 85 minutes. Top 1k is the first 1,000 of the same list.
2. The full top 1k plus every 5th team from 1,001 to 5,000: about 30 minutes, 5k shares within about 1.5 points. The fallback if FPL starts refusing the full run.
3. Third-party sites that publish top-10k ownership: not a free, stable API, and scraping breaks.

## Design

- `jobs/squadsense/top_managers.py`, run as `python -m squadsense.top_managers` by its own workflow (`.github/workflows/top-managers.yml`, every 2 hours and by hand, 150-minute timeout). It reads `bootstrap-static`, and if `top_managers/{gw}` for the current gameweek is already saved, it stops. Otherwise it reads the top 5,000 teams of the overall league and each team's picks for that gameweek.
- Saved per gameweek as raw `top_managers/{gw}`: for each tier (1,000 and 5,000): teams read, the points of the last team in the tier, average hits, chips played, and per player: owned, started, captained, normal-week effective ownership (captain 2, starter 1, Free Hit teams left out) and this week's effective ownership (the real multipliers, Triple Captain and Bench Boost included). Players nobody owns are left out.
- Transfers in and out: the compact pick list of each team (15 ids and the chip) is saved as raw `top_picks/{gw}`, and the next gameweek's run compares each team still in the tier with its own list from the week before (teams that played Free Hit either week are skipped). Teams new to the top 5k have their previous week's picks fetched. The first run has no earlier list, so it shows no transfers. `top_picks/` rows older than two gameweeks are pruned at night.
- The sync (`run_team`) reads the latest `top_managers/` row once and builds the snapshot's `topManagers`: per tier, where you differ (the old exposure maths, against the normal-week ownership), the most owned 13, top captains, chips and transfers. Live picks carry each tier's this-week ownership, so the Live page needs no extra request.
- Website: `/top` (Top managers), `/leagues` redirects to it. Nav label "Top managers". The Dashboard's look (`ds-` cards, `PageHero`), fixed rows.
- Your own picks are still cached as before (`picks/{team}/{gw}`), since the review reads them; that code moves to `team_picks.py`.

## Left to the builder

Exact card layout within the redesigned style, list lengths, and wording.
