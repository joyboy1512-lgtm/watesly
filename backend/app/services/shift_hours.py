"""Shift-hours helpers for team assignment routing."""

from __future__ import annotations

from datetime import UTC, datetime, time
from zoneinfo import ZoneInfo

from app.services.business_hours import DAY_KEYS, DEFAULT_HOURS

DEFAULT_SHIFT_HOURS = {
    "timezone": DEFAULT_HOURS["timezone"],
    "days": dict(DEFAULT_HOURS["days"]),
}


def _parse_slot(raw: list | None) -> tuple[time, time] | None:
    if not raw or len(raw) < 2:
        return None
    start = datetime.strptime(str(raw[0]), "%H:%M").time()
    end = datetime.strptime(str(raw[1]), "%H:%M").time()
    return start, end


def _time_in_slot(current: time, start: time, end: time) -> bool:
    if start <= end:
        return start <= current <= end
    # Overnight shift, e.g. 22:00 → 06:00
    return current >= start or current <= end


def normalize_shift_hours(config: dict | None) -> dict:
    """Return a cleaned shift config; empty/invalid falls back to defaults."""
    if not isinstance(config, dict) or not config:
        return dict(DEFAULT_SHIFT_HOURS)
    timezone_name = str(config.get("timezone") or DEFAULT_SHIFT_HOURS["timezone"])
    days_in = config.get("days") if isinstance(config.get("days"), dict) else {}
    days: dict[str, list[str] | None] = {}
    for key in DAY_KEYS:
        raw = days_in.get(key)
        if raw is None:
            days[key] = None
            continue
        if isinstance(raw, list) and len(raw) >= 2:
            days[key] = [str(raw[0])[:5], str(raw[1])[:5]]
        else:
            days[key] = None
    return {"timezone": timezone_name, "days": days}


def has_configured_shift(config: dict | None) -> bool:
    if not isinstance(config, dict) or not config:
        return False
    days = config.get("days")
    if not isinstance(days, dict):
        return False
    return any(isinstance(days.get(key), list) and len(days.get(key) or []) >= 2 for key in DAY_KEYS)


def is_within_shift(config: dict | None, *, now: datetime | None = None) -> bool:
    """True when local time falls inside the shift window for the current weekday.

    Overnight windows (start > end) also cover early hours of the following day.
    """
    if not has_configured_shift(config):
        # No shift configured → treat as always available (backward compatible).
        return True
    cfg = normalize_shift_hours(config)
    timezone_name = str(cfg.get("timezone") or "Asia/Kuwait")
    try:
        tz = ZoneInfo(timezone_name)
    except Exception:
        tz = ZoneInfo("Asia/Kuwait")
    local_now = (now or datetime.now(UTC)).astimezone(tz)
    current = local_now.time()
    days = cfg.get("days") or {}

    day_key = DAY_KEYS[local_now.weekday()]
    slot = _parse_slot(days.get(day_key))
    if slot is not None:
        start, end = slot
        if start <= end:
            return start <= current <= end
        # Overnight starting today: only evening portion belongs to today's key.
        if current >= start:
            return True

    # Early-morning remainder of yesterday's overnight shift.
    prev_key = DAY_KEYS[(local_now.weekday() - 1) % 7]
    prev_slot = _parse_slot(days.get(prev_key))
    if prev_slot is not None:
        start, end = prev_slot
        if start > end and current <= end:
            return True
    return False
