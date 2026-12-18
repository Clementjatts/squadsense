"""Storage reads that keep Supabase's data-out allowance low (18 December 2026)."""

import os

import pytest

from squadsense.storage import FileStorage, PostgresStorage, compress_json, decompress_json
from squadsense.sync import histories_to_fetch

HISTORY = [{"element": 7, "round": week, "minutes": 90, "total_points": 6, "expected_goals": "0.41"} for week in range(1, 39)]


def test_compressed_json_round_trips_and_is_smaller():
    """compress_json gives back the same rows and is far smaller than the plain JSON."""
    blob = compress_json(HISTORY)
    assert decompress_json(blob) == HISTORY
    assert len(blob) * 4 < len(str(HISTORY))


def test_file_storage_lists_saved_ids_without_reading_rows(tmp_path):
    """The id lists match what was saved, history and past seasons apart."""
    storage = FileStorage(tmp_path)
    storage.save_player_history(7, HISTORY)
    storage.save_player_history(9, HISTORY)
    storage.save_player_past(7, [])
    assert storage.player_history_ids() == {7, 9}
    assert storage.player_past_ids() == {7}


def test_histories_to_fetch_takes_id_sets():
    """A player missing either his history or his past seasons is fetched."""
    bootstrap = {"elements": [{"id": 7, "team": 1}, {"id": 9, "team": 1}]}
    assert histories_to_fetch(bootstrap, {7, 9}, {7}, [], full_refresh=False) == [9]


@pytest.fixture
def postgres_storage():
    """A PostgresStorage on an empty test database, or a skip when TEST_DATABASE_URL isn't set."""
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL isn't set")
    storage = PostgresStorage(url)
    storage._execute("drop table if exists player_history, player_past", ())
    storage._execute("create table player_history (player_id integer primary key, rows jsonb not null, fetched_at timestamptz)", ())
    storage._execute("create table player_past (player_id integer primary key, seasons jsonb not null, fetched_at timestamptz)", ())
    with open(os.path.join(os.path.dirname(__file__), "..", "..", "db", "compressed-histories.sql")) as migration:
        storage._execute(migration.read(), ())
    return storage


def test_postgres_reads_compressed_rows(postgres_storage):
    """Saved rows come back the same, and the ids come without the rows."""
    postgres_storage.save_player_history(7, HISTORY)
    postgres_storage.save_player_past(7, [{"season_name": "2025/26", "minutes": 2400}])
    assert postgres_storage.load_player_histories() == {7: HISTORY}
    assert postgres_storage.load_player_pasts() == {7: [{"season_name": "2025/26", "minutes": 2400}]}
    assert postgres_storage.player_history_ids() == {7}


def test_postgres_compresses_old_rows_on_first_read(postgres_storage):
    """A row saved before the compressed column existed is read as JSON once and gets its compressed copy."""
    postgres_storage._execute("insert into player_history (player_id, rows) values (9, %s)", ('[{"round": 1}]',))
    assert postgres_storage.load_player_histories() == {9: [{"round": 1}]}
    with postgres_storage.connection.cursor() as cursor:
        cursor.execute("select rows_gz from player_history where player_id = 9")
        assert decompress_json(cursor.fetchone()[0]) == [{"round": 1}]
