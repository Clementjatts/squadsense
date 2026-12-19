"""Tests for runs that meet FPL while it's updating (HTTP 503 that doesn't clear).

FPL takes its API offline for a while after each deadline. On 19 December
2026 three syncs failed that way and each sent a GitHub failure email. Now
the sync stops with a "try again later" exit code, and the workflow starts
it again 30 minutes later.

Run from the jobs/ folder with:  python -m pytest tests/test_fpl_updating.py
"""

import pytest

from squadsense import sync
from squadsense.fpl_client import FplApiError, FplClient, FplUpdating
from squadsense.storage import FileStorage
from tests.sample_data import TEAM_ID, FakeHttpClient, FakeHttpResponse, build_sample
from tests.test_members import MEMBER_ID, member_row, write_members


@pytest.fixture(autouse=True)
def quick_sync(monkeypatch):
    """No waiting between retries, no odds downloads and no chip planning."""
    monkeypatch.setattr("squadsense.fpl_client.time.sleep", lambda seconds: None)
    monkeypatch.setattr("squadsense.sync.market_expected_goals", lambda *args, **kwargs: {})
    monkeypatch.setattr("squadsense.strategy.SOLVER_CHIPS", ())
    monkeypatch.setattr("squadsense.strategy.SENSITIVITY_RUNS", 0)
    monkeypatch.delenv("DATABASE_URL", raising=False)


class UpdatingHttpClient(FakeHttpClient):
    """Answers like FakeHttpClient, except paths starting with `updating_prefix` always get 503."""

    def __init__(self, responses, updating_prefix):
        super().__init__(responses)
        self.updating_prefix = updating_prefix

    def get(self, path):
        if path.startswith(self.updating_prefix):
            self.requested.append(path)
            return FakeHttpResponse(503, None)
        return super().get(path)


def client_for(responses, updating_prefix):
    """An FplClient whose requests under `updating_prefix` keep getting 503."""
    return FplClient(min_seconds_between_requests=0, http_client=UpdatingHttpClient(responses, updating_prefix))


def test_client_raises_fpl_updating_when_503_never_clears():
    client = client_for({}, "entry/")
    with pytest.raises(FplUpdating):
        client.get("entry/1/")
    # It still tried every attempt first, and stays an FplApiError for older callers.
    assert len(client.http_client.requested) == client.max_attempts
    assert issubclass(FplUpdating, FplApiError)


def test_client_keeps_other_errors_as_plain_api_errors():
    client = client_for({}, "entry/")
    with pytest.raises(FplApiError) as error:
        client.get("fixtures/")
    assert not isinstance(error.value, FplUpdating)


def test_run_reports_fpl_updating_when_only_the_owner_squad_got_503(tmp_path):
    sample = build_sample()
    write_members(tmp_path, [member_row(TEAM_ID, role="owner")])
    with pytest.raises(FplUpdating):
        sync.run(None, False, tmp_path, None, client=client_for(sample, f"entry/{TEAM_ID}/"))
    assert FileStorage(tmp_path).load_raw("bootstrap-static") is not None  # the shared stage still ran


def test_run_reports_a_real_failure_when_one_also_happened(tmp_path, monkeypatch):
    sample = build_sample()
    write_members(tmp_path, [member_row(TEAM_ID, role="owner"), member_row(MEMBER_ID)])

    def refuse(self, team_id):
        raise RuntimeError("GitHub refused the request")

    monkeypatch.setattr(FileStorage, "start_team_sync", refuse)
    with pytest.raises(sync.TeamSyncFailed) as failure:
        sync.run(None, False, tmp_path, None, client=client_for(sample, f"entry/{TEAM_ID}/"))
    assert failure.value.team_ids == [TEAM_ID, MEMBER_ID]


def test_main_exits_with_the_retry_code_when_fpl_is_updating(monkeypatch):
    def updating_run(*args, **kwargs):
        raise FplUpdating("entry/1/ returned HTTP 503")

    monkeypatch.setattr(sync, "run", updating_run)
    monkeypatch.setattr("sys.argv", ["squadsense.sync", "--team-id", str(TEAM_ID)])
    with pytest.raises(SystemExit) as exit_info:
        sync.main()
    assert exit_info.value.code == sync.RETRY_LATER_EXIT_CODE
