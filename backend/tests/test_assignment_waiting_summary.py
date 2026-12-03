from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_waiting_summary_route_and_service_exist() -> None:
    routes = (ROOT / "app/api/routes/assignments.py").read_text(encoding="utf-8")
    service = (ROOT / "app/services/assignments.py").read_text(encoding="utf-8")
    conversations = (ROOT / "app/services/conversations.py").read_text(encoding="utf-8")
    assert '@router.get("/waiting-summary")' in routes
    assert "waiting_assignment_summary" in routes
    assert "async def waiting_assignment_summary" in service
    assert "assigned_membership_id.is_(None)" in service
    assert "open_only: bool = False" in conversations
    assert "ConversationStatus.OPEN, ConversationStatus.PENDING" in conversations


def test_inbox_page_supports_open_only_param() -> None:
    page = Path(__file__).resolve().parents[2] / "frontend/src/pages/InboxPage.tsx"
    text = page.read_text(encoding="utf-8")
    assert "open_only" in text
    assert 'urlOpenOnly === "1"' in text or 'searchParams.get("open_only")' in text
