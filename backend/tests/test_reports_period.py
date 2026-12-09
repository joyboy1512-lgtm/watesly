"""Full-period report totals must not follow the old 50 / 150 / 3-row samples."""

from __future__ import annotations

import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.models.campaign import CampaignStatus
from app.models.campaign_recipient import CampaignRecipientStatus
from app.models.contact import Contact
from app.models.conversation import Conversation, ConversationStatus
from app.services.analytics_metrics import campaign_return
from app.services.automations import _failure_reason
from app.services.business_reports import campaigns_report, conversations_report
from tests.test_campaign_reporting_db import make_campaign, make_workspace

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


def test_roi_stays_empty_without_a_recorded_cost() -> None:
    missing = campaign_return(12.5, 3, None)
    assert missing["roi"] is None
    assert missing["cost_recorded"] is False
    recorded = campaign_return(12.5, 3, 10)
    assert recorded["cost_recorded"] is True
    assert recorded["roi"] == 55.0


def test_failure_reason_uses_only_a_stored_provider_message() -> None:
    assert _failure_reason(None) is None
    assert _failure_reason({"messages": [{"id": "wamid"}]}) is None
    assert _failure_reason({"error": {"message": "Message undeliverable"}}) == "Message undeliverable"


async def _conversation(db: AsyncSession, ws: dict, *, created_at: datetime, response_minutes: int | None):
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
            status=ConversationStatus.OPEN,
            created_at=created_at,
            first_response_at=first,
        )
    )


@pytest.mark.asyncio
async def test_response_and_sla_use_the_whole_period(db: AsyncSession):
    ws = await make_workspace(db)
    now = datetime.now(UTC)
    for _ in range(140):
        await _conversation(db, ws, created_at=now - timedelta(hours=2), response_minutes=10)
    for _ in range(20):
        await _conversation(db, ws, created_at=now - timedelta(days=2), response_minutes=100)
    await _conversation(db, ws, created_at=now - timedelta(days=400), response_minutes=100)
    await db.flush()

    report = await conversations_report(db, account_id=ws["account"].id, days=30, limit=1)
    assert report["summary"]["created_in_period"] == 160
    assert report["summary"]["avg_first_response_minutes"] in {21.2, 21.3}
    assert report["summary"]["sla_breaches"] == 20
    assert len(report["sla_breaches"]) == 1


@pytest.mark.asyncio
async def test_old_campaign_report_totals_match_the_campaigns_page(db: AsyncSession):
    ws = await make_workspace(db)
    await make_campaign(
        db,
        ws,
        name="mixed",
        status=CampaignStatus.COMPLETED,
        recipient_statuses=[
            CampaignRecipientStatus.SENT,
            CampaignRecipientStatus.DELIVERED,
            CampaignRecipientStatus.READ,
            CampaignRecipientStatus.FAILED,
        ],
        with_messages=False,
    )
    for index in range(55):
        await make_campaign(
            db,
            ws,
            name=f"extra-{index}",
            status=CampaignStatus.COMPLETED,
            recipient_statuses=[],
            with_messages=False,
        )
    await db.flush()

    report = await campaigns_report(db, account_id=ws["account"].id, days=30, limit=50)
    assert report["summary"]["campaigns"] == 56
    assert len(report["campaigns"]) == 50
    assert report["summary"]["sent"] == 3
    assert report["summary"]["delivered"] == 2
    assert report["summary"]["read"] == 1
    assert report["summary"]["failed"] == 1
    assert report["summary"]["recipients"] == 4
