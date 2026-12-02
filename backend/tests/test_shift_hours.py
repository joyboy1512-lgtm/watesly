from datetime import datetime
from zoneinfo import ZoneInfo

from app.models.assignment_rule import AssignmentStrategy
from app.services.shift_hours import has_configured_shift, is_within_shift, normalize_shift_hours


def test_assignment_strategy_includes_shift_least_open() -> None:
    assert AssignmentStrategy.SHIFT_LEAST_OPEN.value == "shift_least_open"


def test_empty_shift_is_always_available() -> None:
    assert has_configured_shift({}) is False
    assert is_within_shift({}) is True
    assert is_within_shift(None) is True


def test_weekday_shift_window() -> None:
    cfg = {
        "timezone": "Asia/Kuwait",
        "days": {
            "mon": ["09:00", "17:00"],
            "tue": None,
            "wed": None,
            "thu": None,
            "fri": None,
            "sat": None,
            "sun": None,
        },
    }
    monday_noon = datetime(2026, 11, 30, 9, 0, tzinfo=ZoneInfo("UTC"))  # 12:00 Kuwait
    assert is_within_shift(cfg, now=monday_noon) is True
    monday_evening = datetime(2026, 11, 30, 15, 0, tzinfo=ZoneInfo("UTC"))  # 18:00 Kuwait
    assert is_within_shift(cfg, now=monday_evening) is False


def test_overnight_shift_window() -> None:
    cfg = {
        "timezone": "Asia/Kuwait",
        "days": {
            "mon": ["22:00", "06:00"],
            "tue": None,
            "wed": None,
            "thu": None,
            "fri": None,
            "sat": None,
            "sun": None,
        },
    }
    late = datetime(2026, 11, 30, 20, 0, tzinfo=ZoneInfo("UTC"))  # 23:00 Kuwait Monday
    assert is_within_shift(cfg, now=late) is True
    morning = datetime(2026, 12, 1, 1, 0, tzinfo=ZoneInfo("UTC"))  # 04:00 Kuwait Tuesday
    assert is_within_shift(cfg, now=morning) is True
    after = datetime(2026, 12, 1, 4, 0, tzinfo=ZoneInfo("UTC"))  # 07:00 Kuwait Tuesday
    assert is_within_shift(cfg, now=after) is False


def test_normalize_shift_hours() -> None:
    normalized = normalize_shift_hours({"timezone": "Asia/Kuwait", "days": {"mon": ["9:00", "18:00"]}})
    assert normalized["timezone"] == "Asia/Kuwait"
    assert normalized["days"]["mon"] == ["9:00", "18:00"]
    assert normalized["days"]["tue"] is None
