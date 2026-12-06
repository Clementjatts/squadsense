"""The Deadline room's data from the sync: the brief check and FPL's news time."""

from datetime import datetime, timezone

from squadsense import alerts, briefs
from squadsense.storage import FileStorage
from tests.test_squadsense import brief_snapshot


def test_brief_check_without_a_saved_brief():
    assert briefs.brief_check(None, brief_snapshot()) == {"saved": False, "changes": []}


def test_brief_check_lists_what_moved_since_the_brief():
    saved = briefs.brief_summary(brief_snapshot())
    saved["captain"] = 3
    assert briefs.brief_check(saved, brief_snapshot()) == {"saved": True, "changes": ["Captain was Palmer"]}


def test_briefs_open_the_deadline_room(tmp_path):
    storage = FileStorage(tmp_path)
    day_before = datetime(2026, 11, 26, 22, 30, tzinfo=timezone.utc)
    two_hours_before = datetime(2026, 11, 27, 16, 30, tzinfo=timezone.utc)
    assert alerts.plan_brief_alert(brief_snapshot(), day_before, storage)[0].path == "/deadline"
    assert alerts.final_call_alert(brief_snapshot(), two_hours_before, storage)[0].path == "/deadline"
