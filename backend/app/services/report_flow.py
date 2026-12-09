"""Period flow for reports: summary, daily open/close, heatmap, and the rows behind a number.

Counts use the same conversation window as the existing reports. A rate is
omitted when its numerator is not a stored subset of its denominator. Campaign
replies stay unavailable because no reply is stored on a recipient.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID

from sqlalchemy import and_, extract, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.campaign import Campaign
from app.models.campaign_recipient import CampaignRecipient, CampaignRecipientStatus
from app.models.catalog_order import CatalogOrder
from app.models.contact import Contact
from app.models.conversation import Conversation, ConversationStatus
from app.models.conversation_event import ConversationEvent
from app.models.deal import Deal
from app.models.whatsapp_account import WhatsAppAccount
from app.services.analytics import ReportScope
from app.services.campaign_reporting import DELIVERED_STATUSES, SENT_STATUSES, campaign_activity_at, rate, resolve_timezone

RECORD_LIMIT = 50
SIMILAR_MIN_SENT = 30
SLA_MINUTES = 15

RECORD_KINDS = {
    "incoming",
    "first_response",
    "closed",
    "sla",
    "opened_on",
    "closed_on",
    "wait_unassigned",
    "wait_assigned",
    "cell",
}


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def _scope_filters(account_id: UUID, scope: ReportScope) -> list:
    clauses = [Conversation.account_id == account_id, Conversation.deleted_at.is_(None)]
    if scope.channel_id is not None:
        clauses.append(Conversation.channel_id == scope.channel_id)
    if scope.membership_ids is not None:
        if not scope.membership_ids:
            clauses.append(Conversation.id.is_(None))
        else:
            clauses.append(Conversation.assigned_membership_id.in_(scope.membership_ids))
    return clauses


def _created_window(account_id: UUID, scope: ReportScope, start: datetime, end: datetime) -> list:
    return [
        *_scope_filters(account_id, scope),
        Conversation.created_at >= start,
        Conversation.created_at < end,
    ]


def _closed_window(account_id: UUID, scope: ReportScope, start: datetime, end: datetime) -> list:
    return [
        *_scope_filters(account_id, scope),
        Conversation.closed_at.is_not(None),
        Conversation.closed_at >= start,
        Conversation.closed_at < end,
    ]


def _sla_clause(start: datetime, end: datetime):
    sla = timedelta(minutes=SLA_MINUTES)
    now = datetime.now(UTC)
    late = and_(
        Conversation.first_response_at.is_not(None),
        Conversation.first_response_at - Conversation.created_at > sla,
    )
    waiting = and_(
        Conversation.first_response_at.is_(None),
        Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]),
        Conversation.created_at <= now - sla,
    )
    return and_(Conversation.created_at >= start, Conversation.created_at < end, or_(late, waiting))


def _local(column, tz_name: str):
    return func.timezone(tz_name, column)


async def _count(db: AsyncSession, *clauses) -> int:
    return int((await db.scalar(select(func.count(Conversation.id)).where(*clauses))) or 0)


async def _avg_first(db: AsyncSession, *clauses) -> tuple[float | None, int]:
    sample = int(
        (await db.scalar(select(func.count(Conversation.id)).where(*clauses, Conversation.first_response_at.is_not(None))))
        or 0
    )
    if sample == 0:
        return None, 0
    value = await db.scalar(
        select(func.avg(extract("epoch", Conversation.first_response_at - Conversation.created_at) / 60.0)).where(
            *clauses, Conversation.first_response_at.is_not(None)
        )
    )
    return (round(float(value), 1) if value is not None else None), sample


async def _card_block(db: AsyncSession, account_id: UUID, scope: ReportScope, start: datetime, end: datetime) -> dict:
    created = _created_window(account_id, scope, start, end)
    incoming = await _count(db, *created)
    first, sample = await _avg_first(db, *created)
    closed = await _count(db, *_closed_window(account_id, scope, start, end))
    sla = await _count(db, *_scope_filters(account_id, scope), _sla_clause(start, end))
    return {
        "incoming": {"value": incoming, "basis": "conversations_created_in_period"},
        "first_response": {"value": first, "sample": sample, "basis": "mean_minutes_until_first_response"},
        "closed": {"value": closed, "basis": "closed_at_in_period"},
        "sla": {"value": sla, "basis": "late_or_still_waiting_in_period", "sla_minutes": SLA_MINUTES},
    }


async def _assignment_durations(db: AsyncSession, account_id: UUID, scope: ReportScope) -> dict:
    assigned_at = (
        select(
            ConversationEvent.conversation_id.label("conversation_id"),
            func.min(ConversationEvent.created_at).label("assigned_at"),
        )
        .where(
            ConversationEvent.event_type == "conversation_updated",
            ConversationEvent.data["assigned_membership_id"].as_string().is_not(None),
        )
        .group_by(ConversationEvent.conversation_id)
        .subquery()
    )
    created = _created_window(account_id, scope, scope.since, scope.until)
    before = await db.scalar(
        select(func.avg(extract("epoch", assigned_at.c.assigned_at - Conversation.created_at) / 60.0))
        .select_from(Conversation)
        .join(assigned_at, assigned_at.c.conversation_id == Conversation.id)
        .where(*created, assigned_at.c.assigned_at >= Conversation.created_at)
    )
    before_sample = int(
        (
            await db.scalar(
                select(func.count(Conversation.id))
                .select_from(Conversation)
                .join(assigned_at, assigned_at.c.conversation_id == Conversation.id)
                .where(*created, assigned_at.c.assigned_at >= Conversation.created_at)
            )
        )
        or 0
    )
    after = await db.scalar(
        select(func.avg(extract("epoch", Conversation.first_response_at - assigned_at.c.assigned_at) / 60.0))
        .select_from(Conversation)
        .join(assigned_at, assigned_at.c.conversation_id == Conversation.id)
        .where(
            *created,
            Conversation.first_response_at.is_not(None),
            assigned_at.c.assigned_at <= Conversation.first_response_at,
        )
    )
    after_sample = int(
        (
            await db.scalar(
                select(func.count(Conversation.id))
                .select_from(Conversation)
                .join(assigned_at, assigned_at.c.conversation_id == Conversation.id)
                .where(
                    *created,
                    Conversation.first_response_at.is_not(None),
                    assigned_at.c.assigned_at <= Conversation.first_response_at,
                )
            )
        )
        or 0
    )
    return {
        "before_minutes": round(float(before), 1) if before is not None else None,
        "before_sample": before_sample,
        "after_minutes": round(float(after), 1) if after is not None else None,
        "after_sample": after_sample,
        "basis": "conversation_updated_assigned_membership_id" if before_sample or after_sample else "assignment_event_missing",
    }


async def flow_summary(db: AsyncSession, *, account_id: UUID, scope: ReportScope, tz_name: str | None) -> dict:
    tz = await resolve_timezone(db, account_id, tz_name)
    current = await _card_block(db, account_id, scope, scope.since, scope.until)
    previous = await _card_block(db, account_id, scope, scope.prev_since, scope.since)
    for key, card in current.items():
        card["previous"] = previous[key]["value"]
        if key == "first_response":
            card["previous_sample"] = previous[key]["sample"]
    live = _scope_filters(account_id, scope)
    open_pending = and_(*live, Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]))
    unassigned = await _count(db, open_pending, Conversation.assigned_membership_id.is_(None))
    assigned_waiting = await _count(
        db,
        open_pending,
        Conversation.assigned_membership_id.is_not(None),
        Conversation.first_response_at.is_(None),
    )
    return {
        "timezone": str(tz),
        "period": {"since": _aware(scope.since).isoformat(), "until": _aware(scope.until).isoformat()},
        "previous_period": {"since": _aware(scope.prev_since).isoformat(), "until": _aware(scope.since).isoformat()},
        "cards": current,
        "wait": {
            "unassigned": unassigned,
            "assigned_waiting": assigned_waiting,
            "basis": "current_assignment_and_first_response",
            "durations": await _assignment_durations(db, account_id, scope),
        },
    }


def _dates(scope: ReportScope, tz) -> list[date]:
    start = _aware(scope.since).astimezone(tz).date()
    end = (_aware(scope.until) - timedelta(microseconds=1)).astimezone(tz).date()
    days = []
    cursor = start
    while cursor <= end and len(days) <= 366:
        days.append(cursor)
        cursor += timedelta(days=1)
    return days


async def flow_daily(db: AsyncSession, *, account_id: UUID, scope: ReportScope, tz_name: str | None) -> dict:
    tz = await resolve_timezone(db, account_id, tz_name)
    opened_rows = (
        await db.execute(
            select(func.date(_local(Conversation.created_at, str(tz))).label("day"), func.count(Conversation.id))
            .where(*_created_window(account_id, scope, scope.since, scope.until))
            .group_by("day")
        )
    ).all()
    closed_rows = (
        await db.execute(
            select(func.date(_local(Conversation.closed_at, str(tz))).label("day"), func.count(Conversation.id))
            .where(*_closed_window(account_id, scope, scope.since, scope.until))
            .group_by("day")
        )
    ).all()
    opened = {str(day): int(count) for day, count in opened_rows}
    closed = {str(day): int(count) for day, count in closed_rows}
    series = [
        {"date": day.isoformat(), "opened": opened.get(day.isoformat(), 0), "closed": closed.get(day.isoformat(), 0)}
        for day in _dates(scope, tz)
    ]
    return {"timezone": str(tz), "series": series}


async def flow_heatmap(
    db: AsyncSession, *, account_id: UUID, scope: ReportScope, tz_name: str | None, metric: str
) -> dict:
    tz = await resolve_timezone(db, account_id, tz_name)
    local = _local(Conversation.created_at, str(tz))
    rows = (
        await db.execute(
            select(
                extract("dow", local).label("dow"),
                extract("hour", local).label("hour"),
                func.count(Conversation.id).label("volume"),
                func.count(Conversation.id).filter(Conversation.first_response_at.is_not(None)).label("sample"),
                func.avg(extract("epoch", Conversation.first_response_at - Conversation.created_at) / 60.0)
                .filter(Conversation.first_response_at.is_not(None))
                .label("wait"),
            )
            .where(*_created_window(account_id, scope, scope.since, scope.until))
            .group_by("dow", "hour")
        )
    ).all()
    matrix = [[{"value": None, "sample": 0} for _ in range(24)] for _ in range(7)]
    peak = 0.0
    chosen = "wait" if metric == "wait" else "volume"
    for row in rows:
        dow = int(row.dow)
        hour = int(row.hour)
        sample = int(row.sample or 0)
        if chosen == "wait":
            value = round(float(row.wait), 1) if row.wait is not None else None
            cell_sample = sample
        else:
            value = int(row.volume or 0)
            cell_sample = value
        matrix[dow][hour] = {"value": value, "sample": cell_sample}
        if value is not None:
            peak = max(peak, float(value))
    return {"timezone": str(tz), "metric": chosen, "matrix": matrix, "peak": peak}


def _record_clauses(
    account_id: UUID,
    scope: ReportScope,
    *,
    kind: str,
    tz_name: str,
    on_date: date | None,
    dow: int | None,
    hour: int | None,
) -> list:
    if kind == "incoming":
        return _created_window(account_id, scope, scope.since, scope.until)
    if kind == "first_response":
        return [*_created_window(account_id, scope, scope.since, scope.until), Conversation.first_response_at.is_not(None)]
    if kind == "closed":
        return _closed_window(account_id, scope, scope.since, scope.until)
    if kind == "sla":
        return [*_scope_filters(account_id, scope), _sla_clause(scope.since, scope.until)]
    if kind in {"opened_on", "closed_on"} and on_date is not None:
        column = Conversation.created_at if kind == "opened_on" else Conversation.closed_at
        window = _created_window if kind == "opened_on" else _closed_window
        return [*window(account_id, scope, scope.since, scope.until), func.date(_local(column, tz_name)) == on_date]
    if kind == "wait_unassigned":
        return [
            *_scope_filters(account_id, scope),
            Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]),
            Conversation.assigned_membership_id.is_(None),
        ]
    if kind == "wait_assigned":
        return [
            *_scope_filters(account_id, scope),
            Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]),
            Conversation.assigned_membership_id.is_not(None),
            Conversation.first_response_at.is_(None),
        ]
    if kind == "cell" and dow is not None and hour is not None:
        local = _local(Conversation.created_at, tz_name)
        return [
            *_created_window(account_id, scope, scope.since, scope.until),
            extract("dow", local) == dow,
            extract("hour", local) == hour,
        ]
    return [Conversation.id.is_(None)]


async def flow_records(
    db: AsyncSession,
    *,
    account_id: UUID,
    scope: ReportScope,
    tz_name: str | None,
    kind: str,
    on_date: date | None,
    dow: int | None,
    hour: int | None,
    limit: int = RECORD_LIMIT,
) -> dict:
    tz = await resolve_timezone(db, account_id, tz_name)
    if kind not in RECORD_KINDS:
        raise ValueError("UNKNOWN_RECORD_KIND")
    if kind in {"opened_on", "closed_on"} and on_date is None:
        raise ValueError("DATE_REQUIRED")
    if kind == "cell" and (dow is None or hour is None):
        raise ValueError("CELL_REQUIRED")
    clauses = _record_clauses(account_id, scope, kind=kind, tz_name=str(tz), on_date=on_date, dow=dow, hour=hour)
    total = await _count(db, *clauses)
    minutes = extract("epoch", func.coalesce(Conversation.first_response_at, func.now()) - Conversation.created_at) / 60.0
    rows = (
        await db.execute(
            select(Conversation, Contact, minutes.label("waiting_minutes"))
            .join(Contact, Contact.id == Conversation.contact_id)
            .where(*clauses)
            .order_by(Conversation.created_at.desc())
            .limit(min(limit, RECORD_LIMIT))
        )
    ).all()
    records = []
    for conv, contact, waiting in rows:
        status = conv.status.value if hasattr(conv.status, "value") else str(conv.status)
        records.append(
            {
                "conversation_id": str(conv.id),
                "display_name": contact.display_name,
                "phone": contact.external_address,
                "status": status,
                "assigned": conv.assigned_membership_id is not None,
                "created_at": conv.created_at.isoformat() if conv.created_at else None,
                "first_response_at": conv.first_response_at.isoformat() if conv.first_response_at else None,
                "closed_at": conv.closed_at.isoformat() if conv.closed_at else None,
                "waiting_minutes": round(float(waiting), 1) if waiting is not None else None,
            }
        )
    return {"kind": kind, "total": total, "shown": len(records), "records": records}


def _campaign_window(account_id: UUID, scope: ReportScope, whatsapp_account_id: UUID | None = None) -> list:
    # The campaign report dates a row by its activity (start, else schedule, else creation).
    activity = campaign_activity_at()
    clauses = [
        Campaign.account_id == account_id,
        activity >= scope.since,
        activity < scope.until,
    ]
    if whatsapp_account_id is not None:
        clauses.append(Campaign.whatsapp_account_id == whatsapp_account_id)
    if scope.channel_id is not None:
        clauses.append(
            Campaign.whatsapp_account_id.in_(
                select(WhatsAppAccount.id).where(
                    WhatsAppAccount.account_id == account_id,
                    WhatsAppAccount.channel_id == scope.channel_id,
                )
            )
        )
    if scope.user_ids is not None:
        if not scope.user_ids:
            clauses.append(Campaign.id.is_(None))
        else:
            clauses.append(Campaign.created_by_user_id.in_(scope.user_ids))
    return clauses


def _step(key: str, count: int | None, rate_value: float | None, basis: str, *, available: bool = True) -> dict:
    return {"key": key, "count": count, "rate": rate_value, "basis": basis, "available": available}


async def _attributed_counts(db: AsyncSession, account_id: UUID, campaign_ids: list[UUID], scope: ReportScope) -> dict:
    if not campaign_ids:
        return {"orders": 0, "deals": 0, "deals_won": 0}
    contacts = select(Contact.id).where(Contact.account_id == account_id, Contact.source_campaign_id.in_(campaign_ids))
    orders = int(
        (
            await db.scalar(
                select(func.count(CatalogOrder.id)).where(
                    CatalogOrder.account_id == account_id,
                    CatalogOrder.created_at >= scope.since,
                    CatalogOrder.created_at < scope.until,
                    CatalogOrder.contact_id.in_(contacts),
                )
            )
        )
        or 0
    )
    deal_filter = (
        Deal.account_id == account_id,
        Deal.created_at >= scope.since,
        Deal.created_at < scope.until,
        Deal.contact_id.in_(contacts),
    )
    deals = int((await db.scalar(select(func.count(Deal.id)).where(*deal_filter))) or 0)
    won = int((await db.scalar(select(func.count(Deal.id)).where(*deal_filter, Deal.stage == "won"))) or 0)
    return {"orders": orders, "deals": deals, "deals_won": won}


async def _recipient_totals(db: AsyncSession, campaign_ids: list[UUID]) -> dict:
    if not campaign_ids:
        return {"recipients": 0, "sent": 0, "delivered": 0, "read": 0, "failed": 0}
    row = (
        await db.execute(
            select(
                func.count(CampaignRecipient.id),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status.in_(SENT_STATUSES)),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status.in_(DELIVERED_STATUSES)),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status == CampaignRecipientStatus.READ.value),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status == CampaignRecipientStatus.FAILED.value),
            ).where(CampaignRecipient.campaign_id.in_(campaign_ids))
        )
    ).one()
    recipients, sent, delivered, read, failed = (int(value or 0) for value in row)
    return {"recipients": recipients, "sent": sent, "delivered": delivered, "read": read, "failed": failed}


def _funnel(metrics: dict, attributed: dict) -> list[dict]:
    sent = metrics["sent"]
    delivered = metrics["delivered"]
    return [
        _step("targets", metrics["recipients"], None, "recipient_rows"),
        _step("sent", sent, rate(sent, metrics["recipients"]), "sent_over_targets"),
        _step("delivered", delivered, rate(delivered, sent), "delivered_over_sent"),
        _step("read", metrics["read"], rate(metrics["read"], delivered), "read_over_delivered"),
        _step("reply", None, None, "reply_not_stored", available=False),
        _step("orders", attributed["orders"], None, "source_campaign_orders"),
        _step("deals", attributed["deals"], None, "source_campaign_deals"),
    ]


async def campaign_flow(
    db: AsyncSession,
    *,
    account_id: UUID,
    scope: ReportScope,
    campaign_id: UUID | None,
    whatsapp_account_id: UUID | None = None,
) -> dict:
    if campaign_id is not None:
        campaign = await db.get(Campaign, campaign_id)
        if campaign is None or campaign.account_id != account_id:
            raise ValueError("CAMPAIGN_NOT_FOUND")
        ids = [campaign.id]
        name = campaign.name
        template_id = campaign.template_id
    else:
        if whatsapp_account_id is not None:
            owned = await db.get(WhatsAppAccount, whatsapp_account_id)
            if owned is None or owned.account_id != account_id:
                raise ValueError("CHANNEL_NOT_FOUND")
        ids = list(
            (
                await db.execute(select(Campaign.id).where(*_campaign_window(account_id, scope, whatsapp_account_id)))
            ).scalars().all()
        )
        name = None
        template_id = None
    metrics = await _recipient_totals(db, ids)
    attributed = await _attributed_counts(db, account_id, ids, scope)
    similar: list[dict] = []
    similar_reason = None
    if campaign_id is not None and template_id is not None:
        grouped = (
            await db.execute(
                select(
                    Campaign.id,
                    Campaign.name,
                    func.count(CampaignRecipient.id).filter(CampaignRecipient.status.in_(SENT_STATUSES)),
                    func.count(CampaignRecipient.id).filter(CampaignRecipient.status.in_(DELIVERED_STATUSES)),
                    func.count(CampaignRecipient.id).filter(CampaignRecipient.status == CampaignRecipientStatus.READ.value),
                )
                .outerjoin(CampaignRecipient, CampaignRecipient.campaign_id == Campaign.id)
                .where(
                    Campaign.account_id == account_id,
                    Campaign.template_id == template_id,
                    Campaign.id != campaign_id,
                )
                .group_by(Campaign.id, Campaign.name)
            )
        ).all()
        for other_id, other_name, sent, delivered, read in grouped:
            sent_count = int(sent or 0)
            if sent_count < SIMILAR_MIN_SENT:
                continue
            delivered_count = int(delivered or 0)
            read_count = int(read or 0)
            similar.append(
                {
                    "id": str(other_id),
                    "name": other_name,
                    "sent": sent_count,
                    "delivery_rate": rate(delivered_count, sent_count),
                    "read_rate": rate(read_count, delivered_count),
                }
            )
        similar.sort(key=lambda item: (-(item["read_rate"] or -1), -item["sent"]))
        similar = similar[:3]
        if not similar:
            similar_reason = "not_enough_similar"
    return {
        "campaign_id": str(campaign_id) if campaign_id else None,
        "name": name,
        "campaigns": len(ids),
        "metrics": metrics,
        "deals_won": attributed["deals_won"],
        "steps": _funnel(metrics, attributed),
        "reply": {"available": False, "basis": "reply_not_stored"},
        "similar": similar,
        "similar_basis": "same_template_and_min_sent" if campaign_id else None,
        "similar_min_sent": SIMILAR_MIN_SENT,
        "similar_reason": similar_reason,
    }
