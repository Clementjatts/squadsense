# Deadline room

Approved by Clement on 6 December 2026, aiming to ship before the GW15 deadline.

## Why

Clement follows the Planner exactly. On the morning of a deadline he needs one screen for the checks the Planner doesn't make: which moves are still to make and how sure the plan is of each, news since the plan was made, tonight's price changes that touch this week's moves, and whether the eleven and bench are safe.

## Goals

- One page, `/deadline`, with four cards: Moves to make, Lineup check, News, Tonight's prices.
- Everything follows the plan as the Planner shows it (`lib/plannedWeek.ts`), including Clement's own Planner edits.
- Move tags match the brief emails (`briefs.move_tag`): FIRM, CLOSE CALL, MAKE NOW, plus DONE and YOUR PICK.
- The plan brief and final call alerts open this page.

## Non-goals

- Repeating the captain, vice or chip. The page links to the Planner and the Plan page for those.
- Changing the plan or the lineup from this page.
- A header tab: the header is full. The page is reached from the alerts, the Dashboard's This week card and the phone's More menu.

## Approaches

1. A page around data the snapshot already has, plus two small sync additions (chosen). The brief email's data isn't stored in a page-ready form, but its parts are: plan moves with re-solve shares, price notes, FPL flags, price predictions.
2. Read the saved brief (`brief/{team}/{gw}`) straight from the website. Rejected: it only holds moves, captain and chips, and the website would need its own copy of the comparison in `briefs.changes_since`.
3. Fold the checks into the Dashboard. Rejected: the Dashboard is already full and the deadline checks only matter for a few hours a week.

## Design

- Sync: each player row carries `newsAdded` (FPL's `news_added`), and the snapshot carries `briefCheck` (`briefs.brief_check`: whether the plan brief went out, and what moved in the plan since).
- `web/lib/deadlineRoom.ts` builds the four lists; `components/deadline/DeadlineCards.tsx` draws them.
- News covers the team you'll field (Free Hit squad, or the squad after the Planner's moves). NEW means FPL added it within 26 hours of the deadline, the plan brief's window.
- Tonight's prices covers only this week's buys and sells with FPL likelihood 5 and no lock (the TONIGHT rule). If the deadline comes before tonight's change, the card says so instead.
- Lineup check: starters FPL gives under 100%, each with the substitute who'd come on (lineup order, each substitute used once), then the bench in order, flagging a doubtful substitute or one with more xP than the one ahead of him (not in a Bench Boost week).
- Layout: every card has the same header, a body with room for five rows that scrolls inside, and a one-line footer; rows are a fixed 64 px (84 px with a two-line detail slot on phones).

## Left to the builder

Wording of the advice lines, colors of tags (from the existing `bc-tag` set).
