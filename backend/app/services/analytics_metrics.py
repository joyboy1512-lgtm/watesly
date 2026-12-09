"""Pure analytics calculations. No database access and no invented rates."""

from __future__ import annotations

from collections import Counter
from datetime import datetime

from app.services.ai_assistant import categorize_conversation, detect_emotion, detect_intent
from app.services.internal_ai import normalize_text

SENT_STATUSES = frozenset({"sent", "delivered", "read"})
DELIVERED_STATUSES = frozenset({"delivered", "read"})


def percent_change(current: float | int, previous: float | int) -> float | None:
    """Percent change. A zero baseline is not growth, so it is not reported as 100%."""
    if previous == 0:
        return None
    return round((float(current) - float(previous)) / float(previous) * 100, 1)


def _status_value(status: object) -> str:
    value = getattr(status, "value", status)
    return str(value or "")


def tally_statuses(statuses: list[object]) -> dict[str, int]:
    """Count recipient or message statuses. A failed send is not a sent message."""
    sent = delivered = read = failed = 0
    for status in statuses:
        value = _status_value(status)
        if value in SENT_STATUSES:
            sent += 1
        if value in DELIVERED_STATUSES:
            delivered += 1
        if value == "read":
            read += 1
        if value == "failed":
            failed += 1
    return {
        "recipients": len(statuses),
        "sent": sent,
        "delivered": delivered,
        "read": read,
        "failed": failed,
    }


def rate(numerator: int, denominator: int) -> float | None:
    if denominator <= 0:
        return None
    return round(numerator / denominator * 100, 1)


def count_reopens(events: list[tuple[str, str | None]]) -> int:
    """Count closed → not-closed transitions. Events must be in time order."""
    last: dict[str, str] = {}
    reopens = 0
    for conversation_id, status in events:
        if not status:
            continue
        previous = last.get(conversation_id)
        if previous == "closed" and status != "closed":
            reopens += 1
        last[conversation_id] = status
    return reopens


def is_transfer_note(body: str | None) -> bool:
    text = body or ""
    if "[تسليم بين الموظفين]" not in text:
        return False
    return "من: غير معيّن" not in text


def average_wait_by_hour(
    rows: list[tuple[datetime, datetime | None]],
) -> list[dict[str, int | float | None]]:
    """rows are (inbound_at, next_outbound_at). Hours are UTC."""
    totals = [0.0] * 24
    samples = [0] * 24
    for inbound_at, outbound_at in rows:
        if outbound_at is None or outbound_at < inbound_at:
            continue
        minutes = (outbound_at - inbound_at).total_seconds() / 60
        hour = inbound_at.hour
        totals[hour] += minutes
        samples[hour] += 1
    return [
        {
            "hour": hour,
            "average_minutes": round(totals[hour] / samples[hour], 1) if samples[hour] else None,
            "samples": samples[hour],
        }
        for hour in range(24)
    ]


def next_outbound_waits(
    messages: list[tuple[str, str, datetime]],
) -> list[tuple[datetime, datetime | None]]:
    """messages are (conversation_id, direction, created_at) ordered by conversation then time."""
    waits: list[tuple[datetime, datetime | None]] = []
    index = 0
    while index < len(messages):
        conversation_id, direction, created_at = messages[index]
        if direction != "inbound":
            index += 1
            continue
        outbound_at = None
        look = index + 1
        while look < len(messages) and messages[look][0] == conversation_id:
            if messages[look][1] == "outbound":
                outbound_at = messages[look][2]
                break
            look += 1
        waits.append((created_at, outbound_at))
        index += 1
    return waits


_COMPLAINT_INTENTS = frozenset({"cancellation"})
_COMPLAINT_CATEGORIES = frozenset({"support"})
_COMPLAINT_EMOTIONS = frozenset({"frustrated"})


def classify_inbound_text(text: str) -> dict[str, str | bool]:
    intent = str(detect_intent(text).get("intent") or "general")
    emotion = str(detect_emotion(text).get("emotion") or "neutral")
    category = str(categorize_conversation([text]).get("category") or "general")
    complaint = (
        intent in _COMPLAINT_INTENTS
        or category in _COMPLAINT_CATEGORIES
        or emotion in _COMPLAINT_EMOTIONS
    )
    question = intent == "question" or category == "faq" or "?" in text or "؟" in text
    topic = intent if intent != "general" else category
    return {
        "topic": topic,
        "emotion": emotion,
        "complaint": complaint,
        "question": question,
    }


def summarize_texts(texts: list[str], *, limit: int = 8) -> dict:
    topics: Counter[str] = Counter()
    emotions: Counter[str] = Counter()
    complaints = 0
    questions = 0
    repeated: Counter[str] = Counter()
    for text in texts:
        if not (text or "").strip():
            continue
        facts = classify_inbound_text(text)
        topics[str(facts["topic"])] += 1
        emotions[str(facts["emotion"])] += 1
        if facts["complaint"]:
            complaints += 1
        if facts["question"]:
            questions += 1
            normalized = normalize_text(text)[:180]
            if len(normalized) >= 8:
                repeated[normalized] += 1
    return {
        "topics": [{"code": code, "count": count} for code, count in topics.most_common(limit)],
        "emotions": {key: emotions.get(key, 0) for key in ("positive", "frustrated", "urgent", "neutral")},
        "complaints": complaints,
        "questions": questions,
        "repeated_questions": [
            {"text": text, "count": count}
            for text, count in repeated.most_common(limit)
            if count >= 2
        ],
        "sample_size": len(texts),
    }


def rfm_segments(
    purchases: list[tuple[str, float, datetime]],
    *,
    now: datetime,
) -> dict:
    """Segment contacts from recorded purchases. Empty input stays unavailable."""
    if not purchases:
        return {"available": False, "orders": 0, "contacts": 0, "value": 0.0, "segments": []}
    by_contact: dict[str, list[tuple[float, datetime]]] = {}
    total = 0.0
    for contact_id, amount, purchased_at in purchases:
        by_contact.setdefault(contact_id, []).append((amount, purchased_at))
        total += amount
    segments: Counter[str] = Counter()
    for rows in by_contact.values():
        last = max(purchased_at for _, purchased_at in rows)
        frequency = len(rows)
        age_days = max(0, (now - last).total_seconds() / 86400)
        if age_days <= 30 and frequency >= 2:
            segments["champions"] += 1
        elif frequency >= 2:
            segments["loyal"] += 1
        elif age_days <= 30:
            segments["recent"] += 1
        elif age_days > 90:
            segments["at_risk"] += 1
        else:
            segments["one_time"] += 1
    order = ("champions", "loyal", "recent", "one_time", "at_risk")
    return {
        "available": True,
        "orders": len(purchases),
        "contacts": len(by_contact),
        "value": round(total, 3),
        "segments": [{"code": code, "contacts": segments.get(code, 0)} for code in order if segments.get(code, 0)],
    }


def rollup_teams(
    agents: list[dict],
    teams: list[tuple[str, str, set[str]]],
) -> list[dict]:
    """teams are (team_id, name, membership ids). Agents missing from every team are unassigned."""
    placed: set[str] = set()
    rows = []
    for team_id, name, member_ids in teams:
        members = [agent for agent in agents if str(agent.get("membership_id")) in member_ids]
        placed.update(str(agent.get("membership_id")) for agent in members)
        rows.append(_team_row(team_id, name, members))
    unassigned = [agent for agent in agents if str(agent.get("membership_id")) not in placed]
    if unassigned:
        rows.append(_team_row(None, "unassigned", unassigned))
    return rows


def _team_row(team_id: str | None, name: str, members: list[dict]) -> dict:
    return {
        "id": team_id,
        "name": name,
        "members": len(members),
        "open_conversations": sum(int(item.get("open_conversations") or 0) for item in members),
        "closed_conversations": sum(int(item.get("closed_conversations") or 0) for item in members),
        "deals_won": sum(int(item.get("deals_won") or 0) for item in members),
    }


def campaign_return(won_value: float, purchase_value: float, cost: float | None) -> dict:
    """ROI needs a recorded cost. A missing cost is not treated as zero."""
    recorded = cost is not None and cost > 0
    roi = None
    if recorded and cost:
        roi = round((won_value + purchase_value - cost) / cost * 100, 1)
    return {
        "won_value": round(won_value, 3),
        "purchase_value": round(purchase_value, 3),
        "cost": round(cost, 3) if recorded and cost is not None else None,
        "roi": roi,
        "cost_recorded": recorded,
    }


def usage_totals(events: list[dict]) -> dict:
    prompt = completion = 0
    saw_tokens = False
    cost = 0.0
    saw_cost = False
    by_outcome: Counter[str] = Counter()
    for event in events:
        by_outcome[str(event.get("outcome") or "unknown")] += 1
        usage = event.get("llm_usage") or {}
        if not isinstance(usage, dict):
            continue
        if usage.get("prompt_tokens") is not None or usage.get("completion_tokens") is not None:
            saw_tokens = True
            prompt += int(usage.get("prompt_tokens") or 0)
            completion += int(usage.get("completion_tokens") or 0)
        if usage.get("cost") is not None:
            saw_cost = True
            cost += float(usage.get("cost") or 0)
    return {
        "decisions": len(events),
        "by_outcome": [{"outcome": key, "count": count} for key, count in by_outcome.most_common()],
        "prompt_tokens": prompt if saw_tokens else None,
        "completion_tokens": completion if saw_tokens else None,
        "cost": round(cost, 4) if saw_cost else None,
        "cost_recorded": saw_cost,
    }
