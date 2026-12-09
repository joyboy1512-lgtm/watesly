"""The report flow uses the full period, and it does not invent a reply or an order."""

from __future__ import annotations

import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.models.contact import Contact
from app.models.conversation import Conversation, ConversationStatus
from app.models.deal import Deal
from app.models.membership import Membership, MembershipRole, MembershipStatus
from app.services.analytics import build_scope
from app.services.business_reports import conversations_report
from app.services.report_flow import campaign_flow, flow_daily, flow_heatmap, flow_records, flow_summary
from tests.test_campaign_reporting_db import make_campaign, make_workspace
from app.models.campaign import CampaignStatus
from app.models.campaign_recipient import CampaignRecipientStatus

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
        exists = (await conn.exec_driver_sql("select to_regclass('public.conversations') is not null")).scalar()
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


async def _conversation(db, ws, *, created_at, response_minutes, closed=False, assigned=None, status=ConversationStatus.OPEN):
    contact = Contact(
        account_id=ws["account"].id,
        organization_id=ws["org"].id,
        channel_id=ws["channel"].id,
        external_address=f"965{uuid.uuid4().int % 10**8:08d}",
        display_name="عميل",
    )
    db.add(contact)
    await db.flush()
    first = created_at + timedelta(minutes=response_minutes) if response_minutes is not None else None
    db.add(
        Conversation(
            account_id=ws["account"].id,
            organization_id=ws["org"].id,
            channel_id=ws["channel"].id,
            contact_id=contact.id,
            status=ConversationStatus.CLOSED if closed else status,
            created_at=created_at,
            first_response_at=first,
            closed_at=created_at + timedelta(hours=1) if closed else None,
            assigned_membership_id=assigned,
        )
    )


@pytest.mark.asyncio
async def test_flow_matches_the_conversation_report_and_splits_waiting(db: AsyncSession):
    ws = await make_workspace(db)
    member = Membership(
        account_id=ws["account"].id,
        user_id=ws["user"].id,
        role=MembershipRole.AGENT,
        status=MembershipStatus.ACTIVE,
    )
    db.add(member)
    await db.flush()
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    for _ in range(8):
        await _conversation(db, ws, created_at=now - timedelta(hours=3), response_minutes=10, closed=True)
    await _conversation(db, ws, created_at=now - timedelta(hours=2), response_minutes=None, assigned=None)
    await _conversation(db, ws, created_at=now - timedelta(hours=2), response_minutes=None, assigned=member.id)
    await _conversation(db, ws, created_at=now - timedelta(days=400), response_minutes=5, closed=True)
    await db.flush()

    scope = build_scope(30)
    report = await conversations_report(db, account_id=ws["account"].id, days=30, limit=50)
    summary = await flow_summary(db, account_id=ws["account"].id, scope=scope, tz_name="Asia/Kuwait")
    assert summary["cards"]["incoming"]["value"] == report["summary"]["created_in_period"] == 10
    assert summary["cards"]["first_response"]["value"] == report["summary"]["avg_first_response_minutes"] == 10.0
    assert summary["cards"]["first_response"]["sample"] == 8
    assert summary["cards"]["closed"]["value"] == 8
    assert summary["cards"]["sla"]["value"] == report["summary"]["sla_breaches"] == 2
    assert summary["wait"]["unassigned"] == 1
    assert summary["wait"]["assigned_waiting"] == 1
    assert summary["wait"]["durations"]["basis"] == "assignment_event_missing"

    daily = await flow_daily(db, account_id=ws["account"].id, scope=scope, tz_name="Asia/Kuwait")
    assert sum(point["opened"] for point in daily["series"]) == 10
    assert sum(point["closed"] for point in daily["series"]) == 8
    heat = await flow_heatmap(db, account_id=ws["account"].id, scope=scope, tz_name="Asia/Kuwait", metric="volume")
    assert sum(cell["value"] or 0 for row in heat["matrix"] for cell in row) == 10
    records = await flow_records(
        db, account_id=ws["account"].id, scope=scope, tz_name="Asia/Kuwait", kind="incoming", on_date=None, dow=None, hour=None, limit=3
    )
    assert records["total"] == 10
    assert records["shown"] == 3

    other = await make_workspace(db, "B")
    other_summary = await flow_summary(db, account_id=other["account"].id, scope=scope, tz_name="Asia/Kuwait")
    assert other_summary["cards"]["incoming"]["value"] == 0


@pytest.mark.asyncio
async def test_campaign_flow_keeps_reply_empty_and_attributes_only_the_source(db: AsyncSession):
    ws = await make_workspace(db)
    campaign = await make_campaign(
        db,
        ws,
        name="spring",
        status=CampaignStatus.COMPLETED,
        recipient_statuses=[CampaignRecipientStatus.READ, CampaignRecipientStatus.SENT, CampaignRecipientStatus.FAILED],
        with_messages=False,
    )
    sourced = Contact(
        account_id=ws["account"].id,
        organization_id=ws["org"].id,
        channel_id=ws["channel"].id,
        external_address=f"965{uuid.uuid4().int % 10**8:08d}",
        display_name="مصدر",
        source_campaign_id=campaign.id,
    )
    other = Contact(
        account_id=ws["account"].id,
        organization_id=ws["org"].id,
        channel_id=ws["channel"].id,
        external_address=f"965{uuid.uuid4().int % 10**8:08d}",
        display_name="آخر",
    )
    db.add_all([sourced, other])
    await db.flush()
    db.add(Deal(account_id=ws["account"].id, contact_id=sourced.id, title="منسوبة", stage="won", amount=4))
    db.add(Deal(account_id=ws["account"].id, contact_id=other.id, title="غير منسوبة", stage="won", amount=9))
    await db.flush()

    story = await campaign_flow(db, account_id=ws["account"].id, scope=build_scope(30), campaign_id=campaign.id)
    assert story["metrics"]["recipients"] == 3
    assert story["metrics"]["sent"] == 2
    assert story["metrics"]["delivered"] == 1
    assert story["metrics"]["read"] == 1
    assert story["reply"]["available"] is False
    reply = next(step for step in story["steps"] if step["key"] == "reply")
    assert reply["count"] is None and reply["rate"] is None
    deals = next(step for step in story["steps"] if step["key"] == "deals")
    assert deals["count"] == 1 and deals["rate"] is None and deals["basis"] == "source_campaign_deals"
    orders = next(step for step in story["steps"] if step["key"] == "orders")
    assert orders["count"] == 0 and orders["rate"] is None
    assert story["similar_reason"] == "not_enough_similar"
    assert story["deals_won"] == 1

    with pytest.raises(ValueError, match="CAMPAIGN_NOT_FOUND"):
        await campaign_flow(db, account_id=ws["account"].id, scope=build_scope(30), campaign_id=uuid.uuid4())


@pytest.mark.asyncio
async def test_campaign_period_follows_activity_not_creation(db: AsyncSession):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    recent = await make_campaign(
        db,
        ws,
        name="recent-activity",
        status=CampaignStatus.COMPLETED,
        recipient_statuses=[CampaignRecipientStatus.READ],
        started_at=now,
        with_messages=False,
    )
    recent.created_at = now - timedelta(days=40)
    await make_campaign(
        db,
        ws,
        name="old-activity",
        status=CampaignStatus.COMPLETED,
        recipient_statuses=[CampaignRecipientStatus.SENT],
        started_at=now - timedelta(days=40),
        with_messages=False,
    )
    await db.flush()

    story = await campaign_flow(db, account_id=ws["account"].id, scope=build_scope(30), campaign_id=None)
    assert story["campaigns"] == 1
    assert story["metrics"]["recipients"] == 1
    assert story["metrics"]["read"] == 1
    assert story["metrics"]["sent"] == 1
