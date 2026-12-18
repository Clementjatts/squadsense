-- Compressed copies of player histories and past seasons (18 December 2026).
--
-- Supabase's free plan allows about 5 GB of data read out of the database
-- per billing cycle. Every sync read every player's history in full (about
-- 10 MB of JSON), which used most of that. The sync now reads these gzip
-- columns instead, about a sixth of the size, and keeps writing the JSON
-- columns so SQL checks still work. Rows saved before this get their
-- compressed copy the first time a sync reads them.
--
-- Safe to run more than once, and safe before the new code is merged: the
-- old code doesn't know these columns exist.
alter table player_history add column if not exists rows_gz bytea;
alter table player_past add column if not exists seasons_gz bytea;
