"""DB-backed accuracy / isolation tests for the read-only campaign reporting layer.

Every test runs inside a transaction that is rolled back. Skips when no
migrated Postgres is reachable at DATABASE_URL.
"""

from __future__ import annotations

import os
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.models.account import Account
from app.models.campaign import Campaign, CampaignStatus
from app.models.campaign_recipient import CampaignRecipient, CampaignRecipientStatus
from app.models.channel import Channel
from app.models.contact import Contact
from app.models.membership import Membership, MembershipRole, MembershipStatus
from app.models.message import Message, MessageDirection, MessageStatus, MessageType
from app.models.organization import Organization
from app.models.organization_membership import OrganizationMembership
from app.models.user import User
from app.models.whatsapp_account import WhatsAppAccount
from app.models.whatsapp_template import WhatsAppTemplate
from app.services import campaign_reporting as reporting
from app.services.campaign_reporting import CampaignFilters

DATABASE_URL = os.environ.get("DATABASE_URL", "")


@pytest.fixture
async def db():
    engine = create_async_engine(DATABASE_URL)
    try:
        conn = await engine.connect()
    except Exception as exc:  # pragma: no cover - environment dependent
        await engine.dispose()
        pytest.skip(f"database unavailable: {exc}")
    try:
        exists = (
            await conn.exec_driver_sql("select to_regclass('public.campaign_recipients') is not null")
        ).scalar()
        await conn.rollback()
        if not exists:
            pytest.skip("database not migrated")
        trans = await conn.begin()
        session = AsyncSession(bind=conn, expire_on_commit=False, join_transaction_mode="create_savepoint")
        try:
            yield session
        finally:
            await session.close()
            await trans.rollback()
    finally:
        await conn.close()
        await engine.dispose()


def _uid() -> str:
    return uuid.uuid4().hex[:8]


TEMPLATE_COMPONENTS = [
    {"type": "HEADER", "format": "TEXT", "text": "عرض {{1}}"},
    {"type": "BODY", "text": "مرحبا {{1}}، خصم {{2}} على منتجاتنا"},
    {"type": "FOOTER", "text": "Watesly"},
    {"type": "BUTTONS", "buttons": [{"type": "URL", "text": "تسوق الآن", "url": "https://example.com"}]},
]


async def make_workspace(db: AsyncSession, label: str = "A") -> dict:
    tag = _uid()
    account = Account(name=f"Acct {label} {tag}")
    db.add(account)
    await db.flush()
    org = Organization(
        account_id=account.id,
        name=f"Org {label}",
        slug=f"org-{tag}",
        country_code="KW",
        currency_code="KWD",
        timezone="Asia/Kuwait",
    )
    db.add(org)
    await db.flush()
    channel = Channel(account_id=account.id, organization_id=org.id, type="whatsapp", name=f"WA {label}")
    db.add(channel)
    await db.flush()
    wa = WhatsAppAccount(
        account_id=account.id,
        organization_id=org.id,
        channel_id=channel.id,
        waba_id=f"waba-{tag}",
        phone_number_id=f"pn-{tag}",
        display_phone_number="+965 5000 0000",
        access_token_encrypted="x",
    )
    db.add(wa)
    user = User(email=f"{tag}@example.test", full_name=f"Owner {label}", password_hash="x")
    db.add(user)
    await db.flush()
    template = WhatsAppTemplate(
        account_id=account.id,
        organization_id=org.id,
        whatsapp_account_id=wa.id,
        name=f"promo_{tag}",
        language="ar",
        category="MARKETING",
        status="APPROVED",
        components=TEMPLATE_COMPONENTS,
        body_text="مرحبا {{1}}، خصم {{2}} على منتجاتنا",
    )
    db.add(template)
    await db.flush()
    return {"account": account, "org": org, "channel": channel, "wa": wa, "user": user, "template": template}


async def make_campaign(
    db: AsyncSession,
    ws: dict,
    *,
    name: str,
    status: CampaignStatus,
    recipient_statuses: list[CampaignRecipientStatus],
    started_at: datetime | None = None,
    scheduled_at: datetime | None = None,
    archived: bool = False,
    with_messages: bool = True,
) -> Campaign:
    campaign = Campaign(
        account_id=ws["account"].id,
        organization_id=ws["org"].id,
        whatsapp_account_id=ws["wa"].id,
        template_id=ws["template"].id,
        created_by_user_id=ws["user"].id,
        name=name,
        status=status,
        started_at=started_at,
        scheduled_at=scheduled_at,
        archived_at=datetime.now(UTC) if archived else None,
    )
    db.add(campaign)
    await db.flush()
    for index, recipient_status in enumerate(recipient_statuses):
        contact = Contact(
            account_id=ws["account"].id,
            organization_id=ws["org"].id,
            channel_id=ws["channel"].id,
            external_address=f"9655{_uid()}",
            display_name=f"عميل {index}",
        )
        db.add(contact)
        await db.flush()
        sent_like = recipient_status in {
            CampaignRecipientStatus.SENT,
            CampaignRecipientStatus.DELIVERED,
            CampaignRecipientStatus.READ,
            CampaignRecipientStatus.FAILED,
        }
        external_id = f"wamid.{_uid()}{index}" if sent_like and recipient_status != CampaignRecipientStatus.FAILED else None
        recipient = CampaignRecipient(
            campaign_id=campaign.id,
            contact_id=contact.id,
            status=recipient_status,
            external_message_id=external_id,
            last_attempt_at=started_at if sent_like else None,
            error_message="(#131026) Message undeliverable" if recipient_status == CampaignRecipientStatus.FAILED else None,
        )
        db.add(recipient)
        if external_id and with_messages:
            delivery_status = None
            if recipient_status in {CampaignRecipientStatus.DELIVERED, CampaignRecipientStatus.READ}:
                event_at = (started_at or datetime.now(UTC)) + timedelta(minutes=5)
                delivery_status = {"id": external_id, "status": recipient_status.value, "timestamp": str(int(event_at.timestamp()))}
            payload = {
                "template_name": ws["template"].name,
                "language_code": "ar",
                "campaign_id": str(campaign.id),
                "components": TEMPLATE_COMPONENTS,
                "send_components": [
                    {"type": "header", "parameters": [{"type": "text", "text": "الشتاء"}]},
                    {"type": "body", "parameters": [{"type": "text", "text": f"عميل {index}"}, {"type": "text", "text": "30%"}]},
                ],
            }
            if delivery_status:
                payload["delivery_status"] = delivery_status
            db.add(Message(
                account_id=ws["account"].id,
                organization_id=ws["org"].id,
                channel_id=ws["channel"].id,
                contact_id=contact.id,
                external_message_id=external_id,
                direction=MessageDirection.OUTBOUND,
                type=MessageType.TEMPLATE,
                from_address="+96550000000",
                to_address=contact.external_address,
                text_body="raw",
                provider_payload=payload,
                status=MessageStatus.SENT,
            ))
    await db.flush()
    return campaign


S = CampaignRecipientStatus


async def test_metrics_do_not_double_count_read_as_extra_messages(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    await make_campaign(
        db, ws, name="Year End", status=CampaignStatus.COMPLETED_WITH_ERRORS, started_at=now,
        recipient_statuses=[S.SENT, S.DELIVERED, S.DELIVERED, S.READ, S.READ, S.READ, S.FAILED, S.SKIPPED, S.PENDING, S.QUEUED],
    )
    summary = await reporting.campaign_summary(
        db, account_id=ws["account"].id, membership=None, filters=CampaignFilters(archive="all")
    )
    assert summary["campaigns"] == 1
    assert summary["recipients"] == 10
    assert summary["sent"] == 6  # sent + delivered + read, each message once
    assert summary["delivered"] == 5  # delivered includes read
    assert summary["read"] == 3
    assert summary["failed"] == 1
    assert summary["skipped"] == 1  # kept apart from failed
    assert summary["pending"] == 2
    assert summary["delivery_rate"] == round(5 / 6 * 100, 1)
    assert summary["read_rate"] == 60.0
    assert summary["reply_rate"] is None and summary["replied"] is None
    assert summary["reply_available"] is False
    assert summary["status_counts"]["completed_with_errors"] == 1
    assert summary["status_counts"]["failed"] == 0
    assert summary["status_counts"]["completed"] == 0


async def test_overall_rate_is_weighted_not_average_of_rates(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    # 1/1 delivered (100%) and 1/9 delivered (11.1%): average would be 55.6%, weighted 20%.
    await make_campaign(db, ws, name="a", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.DELIVERED])
    await make_campaign(db, ws, name="b", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.DELIVERED] + [S.SENT] * 8)
    summary = await reporting.campaign_summary(db, account_id=ws["account"].id, membership=None, filters=CampaignFilters())
    assert summary["delivery_rate"] == 20.0


async def test_zero_denominators_return_none(db):
    ws = await make_workspace(db)
    await make_campaign(db, ws, name="draft", status=CampaignStatus.DRAFT, recipient_statuses=[S.PENDING, S.PENDING])
    await make_campaign(db, ws, name="empty", status=CampaignStatus.DRAFT, recipient_statuses=[])
    summary = await reporting.campaign_summary(db, account_id=ws["account"].id, membership=None, filters=CampaignFilters())
    assert summary["sent"] == 0
    assert summary["delivery_rate"] is None
    assert summary["read_rate"] is None
    page = await reporting.list_campaigns_page(db, account_id=ws["account"].id, membership=None, filters=CampaignFilters())
    empty = next(item for item in page["items"] if item["name"] == "empty")
    assert empty["metrics"]["recipients"] == 0
    assert empty["metrics"]["delivery_rate"] is None


async def test_status_tab_counts_ignore_status_filter_but_respect_others(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    await make_campaign(db, ws, name="Alpha promo", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT])
    await make_campaign(db, ws, name="Alpha draft", status=CampaignStatus.DRAFT, recipient_statuses=[S.PENDING])
    await make_campaign(db, ws, name="Beta", status=CampaignStatus.RUNNING, started_at=now, recipient_statuses=[S.SENDING])
    summary = await reporting.campaign_summary(
        db, account_id=ws["account"].id, membership=None,
        filters=CampaignFilters(search="alpha", statuses=["completed"]),
    )
    assert summary["campaigns"] == 1
    assert summary["status_counts"]["completed"] == 1
    assert summary["status_counts"]["draft"] == 1
    assert summary["status_counts"]["running"] == 0
    assert summary["status_counts_total"] == 2


async def test_archive_scope_is_independent_of_status(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    await make_campaign(db, ws, name="live", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT])
    await make_campaign(db, ws, name="old", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT], archived=True)
    account_id = ws["account"].id
    active = await reporting.list_campaigns_page(db, account_id=account_id, membership=None, filters=CampaignFilters(archive="active"))
    archived = await reporting.list_campaigns_page(db, account_id=account_id, membership=None, filters=CampaignFilters(archive="archived"))
    everything = await reporting.list_campaigns_page(db, account_id=account_id, membership=None, filters=CampaignFilters(archive="all"))
    assert [i["name"] for i in active["items"]] == ["live"]
    assert [i["name"] for i in archived["items"]] == ["old"]
    assert everything["total"] == 2
    assert all(i["status"] == "completed" for i in everything["items"])


async def test_pagination_and_server_sorting(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    for n in range(7):
        await make_campaign(db, ws, name=f"c{n}", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT] * n)
    account_id = ws["account"].id
    page1 = await reporting.list_campaigns_page(db, account_id=account_id, membership=None, filters=CampaignFilters(), page=1, page_size=3, sort="recipients", order="desc")
    page3 = await reporting.list_campaigns_page(db, account_id=account_id, membership=None, filters=CampaignFilters(), page=3, page_size=3, sort="recipients", order="desc")
    assert page1["total"] == 7
    assert [i["metrics"]["recipients"] for i in page1["items"]] == [6, 5, 4]
    assert [i["metrics"]["recipients"] for i in page3["items"]] == [0]


async def test_list_uses_constant_number_of_queries(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    for n in range(12):
        await make_campaign(db, ws, name=f"q{n}", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT, S.READ])
    statements: list[str] = []
    from sqlalchemy import event

    sync_engine = db.bind.sync_engine if hasattr(db.bind, "sync_engine") else db.bind.engine.sync_engine

    def before(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(sync_engine, "before_cursor_execute", before)
    try:
        page = await reporting.list_campaigns_page(db, account_id=ws["account"].id, membership=None, filters=CampaignFilters(), page_size=25)
    finally:
        event.remove(sync_engine, "before_cursor_execute", before)
    assert len(page["items"]) == 12
    assert len([s for s in statements if s.lstrip().upper().startswith("SELECT")]) <= 4


async def test_workspace_isolation(db):
    ws_a = await make_workspace(db, "A")
    ws_b = await make_workspace(db, "B")
    now = datetime.now(UTC)
    await make_campaign(db, ws_a, name="mine", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT])
    foreign = await make_campaign(db, ws_b, name="theirs", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.READ, S.READ])
    account_a = ws_a["account"].id

    page = await reporting.list_campaigns_page(db, account_id=account_a, membership=None, filters=CampaignFilters(archive="all"))
    assert [i["name"] for i in page["items"]] == ["mine"]
    summary = await reporting.campaign_summary(db, account_id=account_a, membership=None, filters=CampaignFilters(archive="all"))
    assert summary["recipients"] == 1 and summary["read"] == 0
    calendar = await reporting.campaign_calendar_events(
        db, account_id=account_a, membership=None, filters=CampaignFilters(),
        start=now.date() - timedelta(days=1), end=now.date() + timedelta(days=1),
    )
    assert [e["name"] for e in calendar["events"]] == ["mine"]
    export = await reporting.export_campaigns(db, account_id=account_a, membership=None, filters=CampaignFilters(archive="all"), ids=[foreign.id])
    assert b"theirs" not in export

    options = await reporting.campaign_filter_options(db, account_id=account_a, membership=None)
    assert [c["name"] for c in options["creators"]] == ["Owner A"]
    assert [tpl["name"] for tpl in options["templates"]] == [ws_a["template"].name]

    for fn in (
        reporting.campaign_details,
        reporting.campaign_recipients_page,
        reporting.campaign_message_preview,
        reporting.campaign_activity_log,
    ):
        with pytest.raises(ValueError, match="CAMPAIGN_NOT_FOUND"):
            await fn(db, account_id=account_a, campaign_id=foreign.id, membership=None)


async def test_branch_scoped_member_cannot_read_other_branch(db):
    ws = await make_workspace(db, "A")
    other_org = Organization(
        account_id=ws["account"].id, name="Other", slug=f"o-{_uid()}", country_code="KW", currency_code="KWD"
    )
    db.add(other_org)
    await db.flush()
    other_channel = Channel(account_id=ws["account"].id, organization_id=other_org.id, type="whatsapp", name="WA other")
    db.add(other_channel)
    await db.flush()
    other_wa = WhatsAppAccount(
        account_id=ws["account"].id, organization_id=other_org.id, channel_id=other_channel.id,
        waba_id=f"w-{_uid()}", phone_number_id=f"p-{_uid()}", display_phone_number="+965 0", access_token_encrypted="x",
    )
    db.add(other_wa)
    await db.flush()
    other_ws = {**ws, "org": other_org, "channel": other_channel, "wa": other_wa}
    now = datetime.now(UTC)
    await make_campaign(db, ws, name="branch-a", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT])
    hidden = await make_campaign(db, other_ws, name="branch-b", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT])

    agent_user = User(email=f"agent-{_uid()}@example.test", full_name="Agent", password_hash="x")
    db.add(agent_user)
    await db.flush()
    membership = Membership(account_id=ws["account"].id, user_id=agent_user.id, role=MembershipRole.BRANCH_ADMIN, status=MembershipStatus.ACTIVE)
    db.add(membership)
    await db.flush()
    db.add(OrganizationMembership(organization_id=ws["org"].id, membership_id=membership.id))
    await db.flush()

    page = await reporting.list_campaigns_page(db, account_id=ws["account"].id, membership=membership, filters=CampaignFilters())
    assert "branch-b" not in [i["name"] for i in page["items"]]
    with pytest.raises(ValueError):
        await reporting.campaign_details(db, account_id=ws["account"].id, campaign_id=hidden.id, membership=membership)


async def test_recipient_times_only_when_known(db):
    ws = await make_workspace(db)
    started = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
    campaign = await make_campaign(
        db, ws, name="times", status=CampaignStatus.COMPLETED, started_at=started,
        recipient_statuses=[S.SENT, S.DELIVERED, S.READ, S.FAILED, S.PENDING],
    )
    data = await reporting.campaign_recipients_page(db, account_id=ws["account"].id, campaign_id=campaign.id, membership=None)
    by_status = {item["status"]: item for item in data["items"]}
    assert by_status["sent"]["sent_at"] == started
    assert by_status["sent"]["delivered_at"] is None and by_status["sent"]["read_at"] is None
    assert by_status["delivered"]["delivered_at"] == started + timedelta(minutes=5)
    assert by_status["delivered"]["read_at"] is None
    assert by_status["read"]["read_at"] == started + timedelta(minutes=5)
    # delivery time was overwritten by the read receipt: unknown, not invented
    assert by_status["read"]["delivered_at"] is None
    assert by_status["failed"]["sent_at"] is None
    assert by_status["failed"]["error_code"] == "131026"
    assert by_status["pending"]["sent_at"] is None
    assert all(item["replied_at"] is None for item in data["items"])
    assert data["filter_counts"] == {
        "sent": 1, "delivered": 1, "read": 1, "failed": 1, "skipped": 0, "pending": 1, "all": 5, "unknown": 0,
    }
    failed_only = await reporting.campaign_recipients_page(db, account_id=ws["account"].id, campaign_id=campaign.id, membership=None, status="failed")
    assert failed_only["total"] == 1


async def test_message_preview_uses_sent_snapshot_not_current_template(db):
    ws = await make_workspace(db)
    campaign = await make_campaign(db, ws, name="snap", status=CampaignStatus.COMPLETED, started_at=datetime.now(UTC), recipient_statuses=[S.READ, S.DELIVERED])
    ws["template"].components = [{"type": "BODY", "text": "EDITED AFTER SEND"}]
    await db.flush()
    preview = await reporting.campaign_message_preview(db, account_id=ws["account"].id, campaign_id=campaign.id, membership=None)
    assert preview["is_historical"] is True and preview["is_sample"] is True
    rendered = preview["rendered"]
    assert rendered["header"]["text"] == "عرض الشتاء"
    assert "خصم 30%" in rendered["body"]
    assert "EDITED" not in rendered["body"]
    assert rendered["footer"] == "Watesly"
    assert rendered["buttons"][0]["type"] == "URL"

    draft = await make_campaign(db, ws, name="draft", status=CampaignStatus.DRAFT, recipient_statuses=[S.PENDING])
    draft_preview = await reporting.campaign_message_preview(db, account_id=ws["account"].id, campaign_id=draft.id, membership=None)
    assert draft_preview["source"] == "current_template"
    assert draft_preview["is_historical"] is False


async def test_activity_log_only_stored_events(db):
    ws = await make_workspace(db)
    started = datetime.now(UTC) + timedelta(minutes=1)
    campaign = await make_campaign(db, ws, name="log", status=CampaignStatus.COMPLETED_WITH_ERRORS, started_at=started, recipient_statuses=[S.SENT, S.FAILED, S.FAILED])
    campaign.completed_at = started + timedelta(minutes=30)
    await db.flush()
    log = await reporting.campaign_activity_log(db, account_id=ws["account"].id, campaign_id=campaign.id, membership=None)
    types = [event["type"] for event in log["events"]]
    assert log["is_complete_audit_log"] is False
    assert types[0] == "created"
    assert "started" in types and "completed_with_errors" in types
    assert "paused" not in types and "approved" not in types and "scheduled_for" not in types
    errors = [event for event in log["events"] if event["type"] == "message_error"]
    assert len(errors) == 1 and errors[0]["count"] == 2 and errors[0]["error_code"] == "131026"


async def test_performance_series_by_sending_date(db):
    ws = await make_workspace(db)
    day1 = datetime(2026, 11, 20, 8, 0, tzinfo=UTC)
    day2 = datetime(2026, 11, 22, 21, 30, tzinfo=UTC)  # 00:30 on 23 Nov in Kuwait
    await make_campaign(db, ws, name="d1", status=CampaignStatus.COMPLETED, started_at=day1, recipient_statuses=[S.SENT, S.DELIVERED, S.READ, S.FAILED, S.PENDING])
    await make_campaign(db, ws, name="d2", status=CampaignStatus.COMPLETED, started_at=day2, recipient_statuses=[S.READ, S.READ])
    series = await reporting.campaign_performance_series(
        db, account_id=ws["account"].id, membership=None,
        filters=CampaignFilters(date_from=date(2026, 11, 19), date_to=date(2026, 11, 24)),
    )
    points = {p["date"]: p for p in series["points"]}
    assert series["basis"] == "sending_date"
    assert len(points) == 6
    assert points[date(2026, 11, 20)] == {"date": date(2026, 11, 20), "sent": 3, "delivered": 2, "read": 1, "failed": 1}
    assert points[date(2026, 11, 23)]["read"] == 2
    assert points[date(2026, 11, 22)]["sent"] == 0
    weekly = await reporting.campaign_performance_series(
        db, account_id=ws["account"].id, membership=None,
        filters=CampaignFilters(date_from=date(2026, 11, 16), date_to=date(2026, 11, 29)), interval="week",
    )
    assert sum(p["sent"] for p in weekly["points"]) == 5


async def test_calendar_excludes_unscheduled_drafts(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    await make_campaign(db, ws, name="draft-no-date", status=CampaignStatus.DRAFT, recipient_statuses=[S.PENDING])
    await make_campaign(db, ws, name="scheduled", status=CampaignStatus.SCHEDULED, scheduled_at=now + timedelta(days=1), recipient_statuses=[S.PENDING])
    await make_campaign(db, ws, name="sent", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT])
    data = await reporting.campaign_calendar_events(
        db, account_id=ws["account"].id, membership=None, filters=CampaignFilters(),
        start=now.date() - timedelta(days=2), end=now.date() + timedelta(days=3),
    )
    names = {e["name"]: e for e in data["events"]}
    assert "draft-no-date" not in names
    assert names["scheduled"]["basis"] == "scheduled_at"
    assert names["sent"]["basis"] == "started_at"


async def test_export_includes_all_matching_rows_not_just_page(db):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    for n in range(30):
        await make_campaign(db, ws, name=f"exp-{n:02d}", status=CampaignStatus.COMPLETED, started_at=now, recipient_statuses=[S.SENT])
    content = await reporting.export_campaigns(db, account_id=ws["account"].id, membership=None, filters=CampaignFilters(search="exp-"))
    text = content.decode("utf-8-sig")
    assert len(text.strip().splitlines()) == 31
    assert "N/A" in text  # replies column never shows 0
    xlsx = await reporting.export_campaigns(db, account_id=ws["account"].id, membership=None, filters=CampaignFilters(search="exp-"), fmt="xlsx")
    assert xlsx[:2] == b"PK"


async def test_reporting_does_not_write(db):
    ws = await make_workspace(db)
    campaign = await make_campaign(db, ws, name="ro", status=CampaignStatus.RUNNING, started_at=datetime.now(UTC), recipient_statuses=[S.SENT, S.PENDING])
    before = (await db.execute(select(func.count(CampaignRecipient.id), func.max(CampaignRecipient.updated_at)).where(CampaignRecipient.campaign_id == campaign.id))).one()
    await reporting.campaign_details(db, account_id=ws["account"].id, campaign_id=campaign.id, membership=None)
    await reporting.campaign_recipients_page(db, account_id=ws["account"].id, campaign_id=campaign.id, membership=None)
    await reporting.campaign_activity_log(db, account_id=ws["account"].id, campaign_id=campaign.id, membership=None)
    assert not db.new and not db.dirty and not db.deleted
    after = (await db.execute(select(func.count(CampaignRecipient.id), func.max(CampaignRecipient.updated_at)).where(CampaignRecipient.campaign_id == campaign.id))).one()
    assert tuple(before) == tuple(after)


def test_reporting_layer_is_read_only_by_construction():
    from pathlib import Path

    root = Path(__file__).parents[1]
    for rel in ("app/services/campaign_reporting.py", "app/api/routes/campaign_analytics.py"):
        source = (root / rel).read_text(encoding="utf-8")
        for forbidden in (".commit(", "db.add(", ".delete(", "publish_event", "add_outbox_event", "run_campaign", "meta_client", "send_template", ".delay(", "@router.post", "@router.patch", "@router.put", "@router.delete"):
            assert forbidden not in source, f"{rel} must stay read-only ({forbidden})"
