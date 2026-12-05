# Own price predictor: implementation plan

**Goal:** keep FPL's progress history, estimate each player's chance to change within 1, 2 and 3 nights, score it against FPL's bands, and show it on Price Watch as a trial.

**Spec:** `docs/superpowers/specs/2026-12-05-own-price-predictor-design.md`

**Global constraints:** free tiers only; no new Python dependencies; prices in tenths of a million; comments and commit messages pass the humanizer checker; no em dashes; alerts and plan notes only when `PRICE_FORECAST_LIVE` is True (False on merge).

## Review focus

1. A player whose price changed inside the speed window: only rows since the change count.
2. Fewer than 3 rows, a locked price, or zero speed: no estimate (null), never a crash.
3. Runs either side of 00:00 UK in summer time: nights count by UK date.
4. A snapshot with no `forecast` field (old snapshots, demo data): the page shows no column.
5. A backtest with too few nights: prints how many it needs instead of scores.

## Task 1: keep the progress history

- `db/price-progress.sql` and `db/schema.sql`: `progress numeric(6,1)`, `hourly_rate integer`, `projections jsonb`, `locked boolean` on `price_snapshots`.
- `storage.save_price_snapshot` (both classes) writes them through one helper `price_snapshot_row(player, taken_at) -> dict`.
- `storage.load_price_history(since) -> list[dict]` (both classes), rows ordered by time, with `taken_at` as an aware datetime.
- Test: `test_price_forecast.py::test_snapshot_row_keeps_progress_and_projections`, `::test_file_storage_round_trips_price_history`.

## Task 2: the estimate (`squadsense/price_forecast.py`)

- `series_since_last_change(rows) -> list[dict]`, `progress_speed(rows, now) -> float | None` (percent per hour, least squares over the last `SPEED_WINDOW_HOURS` 24, at least `MIN_ROWS` 3), `nights_to_cross(progress, speed, now, target) -> float | None`, `chance_within(nights, k, curve) -> float`, `player_forecast(rows, now, curve) -> dict | None`, `build_forecasts(rows, now, curve=CURVE) -> dict[str, dict]`.
- Output per player: `{"nights": float|None, "direction": 1|-1, "rise": [p1, p2, p3], "fall": [p1, p2, p3]}`.
- `nights_to_cross`: hours to reach the target at the current speed; 1 night if that falls before the next 00:00 UK, else 1 + the extra hours / 24.
- `CURVE = {"slope": 2.5, "bias": 0.0}` until the backtest fits one; chance = 1 / (1 + exp(-(slope * (k + 0.5 - nights) + bias))).
- Tests: crossing tonight, in two nights, moving away (null), BST midnight, reset after a price change, too few rows, locked.

## Task 3: the backtest (`squadsense/price_backtest.py`)

- `nights_from_rows(rows) -> dict[day, rows up to that day's last run]`, `outcomes(rows) -> {day: {player: [moved within 1, 2, 3]}}`, `fit_curve(samples) -> curve` (grid search on Brier), `band_rates(samples)`, `rolling_scores(rows, first=7) -> report dict`, `main()`.
- Tests on a made-up history: rolling scores only use earlier nights; too few nights gives a "needs N more nights" message.

## Task 4: snapshot and Price Watch

- Sync saves `build_forecasts(storage.load_price_history(now - 48h), now)` as raw `price_forecast` with `historyDays` (days of progress rows saved).
- `build_price_watch(..., forecast=None)` adds `forecast` to each row and `forecastReady` (historyDays >= 7) and `forecastLive` to the summary.
- `web/lib/types.ts`, `web/lib/prices.ts` (`forecastText(row)`, `risingSoon(row)`), `PriceWatchView.tsx` (column with Trial tag, "Rising soon" filter, phone card line), `tests/prices.test.mts` in `npm test`.

## Task 5: alerts and plan notes (behind the switch)

- `alerts.watch_soon_alert(snapshot, now, watched_ids)`: chance >= `ALERT_CHANCE` 0.7 within 2 nights, not already tonight, once per player per rise (key `watch-soon-{player}-{price}`).
- Plan first-week buys get "likely to rise within 2 nights: buying early saves £0.1m" when live and not already noted.
- Tests for both, on and off.

## Task 6: docs, demo data, apply the SQL, PR

- Sample data and demo snapshot regenerated; CLAUDE.md updated; `docs/backtest-results.md` notes the backtest command and that results are due.
- Apply `db/price-progress.sql` to Supabase (approved with the design).
