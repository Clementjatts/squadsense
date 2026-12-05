-- Keeps FPL's price predictor figures with each price row, for our own
-- price forecast (jobs/squadsense/price_forecast.py). Added 5 December 2026.
-- Safe to run more than once. Older rows keep nulls.
alter table price_snapshots add column if not exists progress numeric(6, 1);       -- price_change_percent
alter table price_snapshots add column if not exists hourly_rate integer;          -- price_change_hourly_rate
alter table price_snapshots add column if not exists projections jsonb;            -- [[offset, projected percent, likelihood], ...]
alter table price_snapshots add column if not exists locked boolean;               -- price_change_locked_until is set
