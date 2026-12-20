# One Gameweek page in place of Live and Review

Approved by Clement on 20 December 2026 after mock-ups (throwaway build on the demo data with made-up live scores; screenshots in the project files, `gameweek-merge/`).

## The idea

Live and Review are the same gameweek at two times. Live shows the latest gameweek whose deadline has passed, and Review shows the last week whose points FPL has confirmed. So for most of the week they show the same gameweek, and for a day or two (from the deadline until FPL confirms the points) they show two different weeks.

The new page, **Gameweek** at `/gameweek`, follows that:

- **While a week is being played** (live week is newer than the last confirmed one), a switch at the top picks between "GW13 live" and "GW12 review". It opens on the live week once its first match has kicked off, and on the review before that. The address keeps `#live` or `#review`, like the Fixtures switch.
- **Once the points are confirmed** (both are the same week), there's no switch. The page is the finished week: the review, with the live cards that still say something (final scores, how you did against the top managers, the minutes-and-bonus list) folded in.

Every section from both pages stays. Nothing is removed; a few facts move so each appears once on a screen.

## Approaches

- **Two tabs or one finished page (picked).** The page follows the calendar: two tabs only while two weeks are worth showing, one page otherwise. Nothing is shown twice on screen.
- **Everything stacked.** Live on top and last week's review below. Simpler, but the page doubles in length for most of the week and shows the same week twice once the points are final.
- **Keep two pages with cross-links.** No merge at all; Clement asked for one page.

## Where every section goes

| Today | During the week (live tab) | Finished week |
| --- | --- | --- |
| Live: Score card (live points, hit, top 5k average and gap) | Row 1, left, as today | Row 1, left: final points after hits, top 5k average and your final gap. In the review tab without live data, the gap to the FPL average instead |
| Live: Live summary (playing, finished, still to play, matches finished, captain, bench, FPL average, FPL highest) | Row 1, right. FPL average and highest move to Across FPL so they show once | Becomes **Week summary**: played 60+, under 60, didn't play, beat their forecast, automatic subs, left on the bench, rank move, overall rank |
| Review: hero figures (your points, FPL average, rank move) | - | Points in the Score card, FPL average in Across FPL, rank move and overall rank in Week summary |
| Live: Starting XI pitch with the Pitch/List switch | Row 2, left, as today | Row 2, left: the Review's pitch (points scored, forecast under each name) keeps the Pitch/List switch; List is the Live list with minutes and bonus |
| Review: Your team pitch | - | Same card as above |
| Review: Your decisions (captain, transfers, chip, bench order, model's forecast) | In the review tab | Row 2, right, as today |
| Live: Matches | Row 2, right, as today | Row 4, left, final scores, beside Expected vs scored |
| Review: Across FPL (highest, average, most captained, top scorers) | **New:** Row 3, left, as "Across FPL so far", built from the same live feed | Row 3, left |
| Live: Against the top managers (1k and 5k) | Row 3, right | Row 3, right, with the final swings |
| Review: Expected vs scored | In the review tab | Row 4, right |
| Review: The plan against you, Your transfers | In the review tab | Row 5, as today |
| Review: How the model did | In the review tab | Row 6, full width |
| Review: Season so far (totals, points each week, season table) | At the bottom of both tabs | At the bottom |

The review tab while a new week is being played is the finished-week layout without the cards that need that week's live data (Matches, Against the top managers, the List view), which never were on the Review page.

## Navigation

- Header: "Review" and "Live" become one link, **Gameweek**.
- Phone tab bar: the Live tab becomes **Gameweek**; Review leaves the More menu.
- `/live` redirects to `/gameweek#live` and `/review` to `/gameweek#review` (in `next.config.mjs`), so old links and bookmarks still work.

## Build notes

- Layout follows the house rules: full width, rows whose cards end on one line, fixed-size rows and slots, plain labels, no em dashes.
- The Review's cards move out of `app/review/page.tsx` into `components/review/`, and `LiveView` is split into its cards so both views can use them. `/api/live` gains the week's most captained player and top scorers so far (from data it already fetches).
- The page reads the snapshot on the server and asks `/api/live` every minute in the browser, as Live does now.
- Two phone problems on the old pages are fixed: the Score card's right side is cut off at 390 px, and the season table's columns are squeezed.
- Tests for the new pure helpers (which view to open, Week summary counts, top scorers, ranks), `npm test`, typecheck, and a headless check at 1440 px, 1920 px and on an iPhone.
