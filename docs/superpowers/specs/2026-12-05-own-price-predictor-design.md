# Our own price predictor

Approved approach: A (5 December 2026). Status: approved by Clement on 5 December 2026.

## Why

FPL's own predictor only tells us about tonight with any confidence. The price audit (22 November to 4 December 2026) found band 5 moved that night 97% of the time, band 4 never moved that night but mostly within two or three, and band 3 under a fifth within three. Buying a player one or two nights before he rises keeps £0.1m each time, and selling before a fall does the same. Over a season that is worth roughly £1m to £2m of team value. FPL's bands can't tell us which band 4 player goes tomorrow and which in three nights. Our own estimate should.

## What we have, and what we don't

- `price_snapshots`: every sync since 21 November 2026 (about 13 a day), each player's price, transfers in and out this gameweek and ownership. Kept 60 days. 14 MB for 14 days.
- `price_predictions/{day}` raws: one per UK day since 22 November, each player's price and FPL's band only.
- About 45 rises and 140 falls in those 14 nights. Too few to fit a model on.
- Not kept anywhere: FPL's progress percent (`price_change_percent`), its projected percent and the later projections (offsets 1 and 2). The website snapshot has them, but only the last 3 snapshots are kept. These are the numbers a predictor needs most.

## Goals

1. Start keeping FPL's progress percent and every projection on every sync, from the day this merges.
2. For each player, estimate the nights until his next change and the chance he rises (or falls) within 1, 2 and 3 nights.
3. Score it against FPL's bands on nights it hasn't seen, and switch it on for alerts only once it wins.
4. Show it on Price Watch, marked as a trial until it has won.

## Non-goals

- Changing the five-week plan's price maths (`likely_price_moves`). The plan keeps using band 5 for tonight. A later change can feed it our two-night estimate once it's proven.
- Paid data or scraping third-party price sites.
- Any machine learning library in the live sync. If a fitted model is needed, its few numbers are fitted offline and typed in, as with `HAUL_CALIBRATION`.

## Anti-goals

- An alert that fires on a guess we haven't checked. Until the backtest says it wins, the estimate never sends anything.
- Doubling the database. The Supabase free tier is 500 MB and the database is 38 MB today.

## Design

### 1. Keep the progress history

Add four nullable columns to `price_snapshots` (SQL in `db/price-progress.sql`, also added to `db/schema.sql`):

- `progress numeric(6,1)`: `price_change_percent`.
- `hourly_rate integer`: `price_change_hourly_rate`, FPL's own speed figure. Added while building, since it costs almost nothing and the backtest can test it against our measured speed.
- `projections jsonb`: every projection as `[offset, projected_percent, likelihood]`.
- `locked boolean`: whether `price_change_locked_until` is set.

`storage.save_price_snapshot` fills them in both the Supabase and the local version. Old rows stay null. Retention stays at 60 days (`PRICE_HISTORY_DAYS`): about 75 MB with the new columns, and 60 days is enough to train and test on. My call, to stay well inside the free tier.

### 2. The estimate (`jobs/squadsense/price_forecast.py`)

For each player not locked:

1. Find his last price change in the snapshots. Progress resets after a change, so only rows since then count.
2. Measure how fast progress is moving: a straight-line fit of progress against time over the last 24 hours of those rows (at least 3 rows, otherwise no estimate).
3. Nights until he crosses +100 or -100: the gap divided by the speed per day, counting each 00:00 UK as one night. A player already past 100 is "tonight".
4. Turn that into a chance within 1, 2 and 3 nights with a logistic curve on the estimated nights (plus FPL's band as a second input if it helps the backtest). The curve's few numbers are fitted offline by the backtest and typed into the file.

The output per player: `nights` (estimate, or null), `riseChance` and `fallChance` for 1, 2 and 3 nights.

If the backtest finds speed adds nothing over FPL's own later projections (offsets 1 and 2), the estimate uses those instead and says so in `docs/backtest-results.md`. Either way the output shape is the same.

### 3. The backtest (`python -m squadsense.price_backtest`)

Replays every night in `price_snapshots`: builds the estimate from rows taken up to that night's last run before 00:00, then checks what happened over the next 1, 2 and 3 nights. Each night is scored with a curve fitted only on the nights before it (a rolling start), after the first 7 nights, so every scored night is held out. (Changed while planning: a fixed last third would never reach 21 held-out nights inside the 60 days kept.) Reports, for rises and falls separately:

- Brier score for "changes within 2 nights", ours against FPL's band turned into a chance (the band's own rate on the training nights).
- For players we'd flag (chance of 70% or more within 2 nights): how many moved within 2 nights, and how many moves we caught.
- The same for "tonight", so we can see it doesn't lose to band 5.

Switch-on rule: `PRICE_FORECAST_LIVE` stays False until our Brier score for "within 2 nights" beats the band's on at least 21 held-out nights, for rises. Clement flips it after reading the result. That is about 3 to 4 weeks after merge.

### 4. Price Watch

`price_watch.watch_row` gains `forecast: {nights, rise: [1, 2, 3], fall: [1, 2, 3]} | null` (typed in `web/lib/types.ts`). The table gets a column "Our forecast" showing, for example, "Rise in 2 nights · 74%". Players with no estimate show a dash. A "Trial" tag sits in the column header while `PRICE_FORECAST_LIVE` is off, with a one-line note under the table saying the forecast is being tested against FPL's bands. A new filter "Rising soon" lists players with a rise chance of 50% or more within 2 nights. Phones get the same text on the second line of each card.

The column only appears once 7 days of progress history exist; until then the page looks as it does today.

### 5. Alerts and plan notes (only when `PRICE_FORECAST_LIVE` is on)

- Watched players you don't own: "Likely to rise within 2 nights" once per player per rise, when the chance is 70% or more (extends `alerts.watch_rise_alert`; the tonight alert stays as it is).
- The plan's first-week buys get a price note "likely to rise within 2 nights: buying early saves £0.1m" when the chance is 70% or more and FPL doesn't already say tonight. The brief tags them MAKE NOW as it does today.

The 70% line is my call and the backtest can move it.

## What's left to the builder

- Whether FPL's band is worth a place in the logistic curve.
- The exact speed window (24 hours) if the backtest prefers 12 or 48.
- How to treat a gameweek deadline, when transfers spike. First version: no special handling, and the backtest reports deadline nights separately.

## Tests

Pytest for the night counting across 00:00 UK and British Summer Time, the progress reset after a price change, the speed fit, the chance curve and the backtest's held-out split. `npm test` for the column text and the "Rising soon" filter. The sample data gets progress and projections so demo mode shows the column.
