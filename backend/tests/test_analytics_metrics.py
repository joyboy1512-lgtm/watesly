from datetime import UTC, datetime

from app.services.analytics_metrics import (
    average_wait_by_hour,
    campaign_return,
    count_reopens,
    is_transfer_note,
    next_outbound_waits,
    percent_change,
    rfm_segments,
    rollup_teams,
    summarize_texts,
    tally_statuses,
    usage_totals,
)


def test_percent_change_does_not_invent_100_from_a_zero_baseline():
    assert percent_change(12, 0) is None
    assert percent_change(0, 0) is None
    assert percent_change(80, 100) == -20.0


def test_failed_messages_are_not_counted_as_sent():
    tallied = tally_statuses(["sent", "delivered", "read", "failed", "failed", "pending"])
    assert tallied["sent"] == 3
    assert tallied["delivered"] == 2
    assert tallied["read"] == 1
    assert tallied["failed"] == 2
    assert tallied["recipients"] == 6


def test_reopen_counts_only_a_closed_to_open_transition():
    events = [
        ("a", "open"),
        ("a", "closed"),
        ("a", None),
        ("a", "open"),
        ("b", "closed"),
        ("b", "pending"),
    ]
    assert count_reopens(events) == 2


def test_transfer_note_ignores_the_first_assignment():
    assert is_transfer_note("[تسليم بين الموظفين]\nمن: سارة\nإلى: علي")
    assert not is_transfer_note("[تسليم بين الموظفين]\nمن: غير معيّن\nإلى: علي")
    assert not is_transfer_note("ملاحظة عادية")


def test_wait_pairs_use_the_next_outbound_in_the_same_conversation():
    first = datetime(2026, 12, 9, 8, 0, tzinfo=UTC)
    reply = datetime(2026, 12, 9, 8, 30, tzinfo=UTC)
    other = datetime(2026, 12, 9, 8, 5, tzinfo=UTC)
    waits = next_outbound_waits([
        ("c1", "inbound", first),
        ("c1", "outbound", reply),
        ("c2", "outbound", other),
    ])
    assert waits == [(first, reply)]
    hours = average_wait_by_hour(waits)
    assert hours[8]["samples"] == 1
    assert hours[8]["average_minutes"] == 30.0


def test_topics_complaints_and_repeated_questions_come_from_the_local_engine():
    summary = summarize_texts(["كم السعر؟", "كم السعر؟", "الخدمة سيئة وغاضب"])
    assert summary["questions"] >= 2
    assert summary["complaints"] >= 1
    assert summary["repeated_questions"][0]["count"] == 2
    assert summary["emotions"]["frustrated"] >= 1


def test_rfm_stays_unavailable_without_purchases_and_segments_real_orders():
    assert rfm_segments([], now=datetime(2026, 12, 9, tzinfo=UTC))["available"] is False
    now = datetime(2026, 12, 9, tzinfo=UTC)
    summary = rfm_segments(
        [
            ("a", 10, datetime(2026, 12, 1, tzinfo=UTC)),
            ("a", 12, datetime(2026, 12, 8, tzinfo=UTC)),
            ("b", 5, datetime(2026, 6, 1, tzinfo=UTC)),
        ],
        now=now,
    )
    assert summary["available"] is True
    assert summary["contacts"] == 2
    codes = {item["code"] for item in summary["segments"]}
    assert "champions" in codes
    assert "at_risk" in codes


def test_team_rollup_puts_members_without_a_team_in_unassigned():
    agents = [
        {"membership_id": "m1", "open_conversations": 2, "closed_conversations": 1, "deals_won": 0},
        {"membership_id": "m2", "open_conversations": 0, "closed_conversations": 4, "deals_won": 1},
    ]
    rows = rollup_teams(agents, [("t1", "المبيعات", {"m1"})])
    assert rows[0]["name"] == "المبيعات"
    assert rows[0]["open_conversations"] == 2
    assert rows[1]["name"] == "unassigned"
    assert rows[1]["deals_won"] == 1


def test_return_is_not_calculated_when_cost_is_missing():
    result = campaign_return(100, 40, None)
    assert result["roi"] is None
    assert result["cost_recorded"] is False
    priced = campaign_return(100, 40, 50)
    assert priced["roi"] == 180.0


def test_usage_cost_is_summed_only_when_the_provider_sent_it():
    empty = usage_totals([{"outcome": "suggest", "llm_usage": None}])
    assert empty["cost"] is None
    assert empty["cost_recorded"] is False
    recorded = usage_totals([
        {"outcome": "auto_customer", "llm_usage": {"prompt_tokens": 10, "completion_tokens": 4, "cost": 0.02}},
        {"outcome": "auto_customer", "llm_usage": {"prompt_tokens": 5, "completion_tokens": 1}},
    ])
    assert recorded["prompt_tokens"] == 15
    assert recorded["cost"] == 0.02
    assert recorded["decisions"] == 2
