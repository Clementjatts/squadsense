# Players drawer on the Planner (design)

18 December 2026. Asked for by Clement in the "Merge Replace and top scorers into overlay" thread; he picked the drawer after seeing mockups of a drawer and a bottom sheet (`/mnt/project-files/players-overlay/`).

## Why

The Planner had three player lists that do one job: "Replace X" (under the pitch, only while a player is picked), "Season top scorers" (at the very bottom of the page) and "Bring in X" (which of your players a bought player replaces). To use any of them Clement had to scroll to the end of the page. He wants one list, in the top scorers' look, that opens over the page and gets out of the way when he clicks elsewhere.

## Goals

- One list with the data of both: shirt, name, club, season points, points per £m, price, ownership, xP over the plan's weeks, and the gain against the player going out when one is picked.
- It opens as a drawer from the right when you click a pitch player (or Sell on a phone), so the pitch stays in view and a click on another player switches who you're replacing.
- A click outside the drawer closes it. The first version had minimize and close buttons; Clement found they did the same job and asked for click-outside instead (18 December 2026).
- A "Browse players" button opens it with no player picked, the old top scorers view. Bring in then asks, inside the drawer, which of your players he replaces.

## Non-goals

- No change to what the Planner computes: the same budget and club-limit rules, the same moves.
- The player panel stays as it is; it opens on top of the drawer and closes back to it.

## Approaches

1. Right-hand drawer (picked): keeps the pitch visible, which is what replacing is about; on a phone it becomes a full-height sheet.
2. Bottom sheet: wider, so it fits more columns, but hides the lower half of the pitch and the bench.
3. A centered modal: covers the pitch completely, so a second pick means closing it first. Dropped.

## How it behaves

- Three states: replacing a player (position tabs held to his position, sorted by xP, your own players kept in and tagged Yours so you can see where they rank (the one going out is lit and tagged Going out; the first version left them out until Clement asked for them back), rows you can't afford or that break the 3-per-club limit dimmed with the reason in place of Add), browsing (All by default, sorted by season points, your own players tagged Yours, Bring in on the rest) and bringing in (your players in his position, weakest first, each with Sell).
- Sorts in every state: xP next N weeks, season points, points per £m. 15 rows, Show more up to 60.
- Adding a move closes the drawer, and so do changing the gameweek, Escape and a click outside it. Clicks on a pitch player or a button that opens the drawer switch what it shows instead.
- No page dimming on a Mac, so the pitch stays clickable. On a phone it is a tall sheet over a dimmed strip; tapping the strip closes it.
- The ranking and the dim-or-add rule live in `web/lib/playersDrawer.ts` with tests; the drawer is `web/components/PlayersDrawer.tsx`, which replaces `TopScorers.tsx`, the replace card and `BringInView`.

## Left to the builder

Exact widths (about 740 px on a Mac), following the mockups.
