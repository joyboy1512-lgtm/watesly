from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import case, extract, false, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.campaign import Campaign
from app.models.campaign_recipient import CampaignRecipient
from app.models.contact import Contact
from app.models.conversation import Conversation, ConversationStatus
from app.models.conversation_rating import ConversationRating
from app.models.deal import Deal
from app.models.membership import Membership
from app.models.message import Message, MessageDirection
from app.models.monthly_active_contact import MonthlyActiveContact
from app.models.channel import Channel
from app.models.whatsapp_account import WhatsAppAccount
from app.services.analytics_metrics import percent_change, rate, tally_statuses

SLA_FIRST_RESPONSE_MINUTES = 15
SLA_RESOLUTION_MINUTES = 240
DEAL_STAGES = ("lead", "qualified", "proposal", "won", "lost")


def _pct_change(current: float | int, previous: float | int) -> float | None:
    return percent_change(current, previous)


def _period_bounds(days: int) -> tuple[datetime, datetime, datetime]:
    now = datetime.now(UTC)
    since = now - timedelta(days=days)
    prev_since = since - timedelta(days=days)
    return since, prev_since, now


@dataclass
class ReportScope:
    days: int
    since: datetime
    until: datetime
    prev_since: datetime
    channel_id: UUID | None = None
    membership_ids: list[UUID] | None = None
    user_ids: list[UUID] | None = None


def build_scope(
    days: int,
    *,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    channel_id: UUID | None = None,
    membership_ids: list[UUID] | None = None,
    user_ids: list[UUID] | None = None,
) -> ReportScope:
    if date_from is not None and date_to is not None and date_to > date_from:
        span = date_to - date_from
        length_days = max(1, min(365, round(span.total_seconds() / 86400) or 1))
        return ReportScope(
            days=length_days,
            since=date_from,
            until=date_to,
            prev_since=date_from - span,
            channel_id=channel_id,
            membership_ids=membership_ids,
            user_ids=user_ids,
        )
    since, prev_since, until = _period_bounds(days)
    return ReportScope(
        days=days,
        since=since,
        until=until,
        prev_since=prev_since,
        channel_id=channel_id,
        membership_ids=membership_ids,
        user_ids=user_ids,
    )


def _window(days: int, scope: ReportScope | None) -> tuple[datetime, datetime, datetime]:
    if scope is None:
        return _period_bounds(days)
    return scope.since, scope.prev_since, scope.until


def _membership_clause(column, scope: ReportScope | None):
    if scope is None or scope.membership_ids is None:
        return None
    if not scope.membership_ids:
        return false()
    return column.in_(scope.membership_ids)


def _channel_clause(column, scope: ReportScope | None):
    if scope is None or scope.channel_id is None:
        return None
    return column == scope.channel_id


def _with_scope(clauses: list, scope: ReportScope | None, *, channel_column=None, membership_column=None) -> list:
    extra = []
    if channel_column is not None:
        clause = _channel_clause(channel_column, scope)
        if clause is not None:
            extra.append(clause)
    if membership_column is not None:
        clause = _membership_clause(membership_column, scope)
        if clause is not None:
            extra.append(clause)
    return [*clauses, *extra]


async def agent_performance(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> list[dict]:
    since, _, until = _window(days, scope)
    members = list(
        (
            await db.execute(
                select(Membership)
                .where(Membership.account_id == account_id)
                .options(selectinload(Membership.user))
            )
        ).scalars().all()
    )
    if scope is not None and scope.membership_ids is not None:
        allowed = set(scope.membership_ids)
        members = [member for member in members if member.id in allowed]
    results = []
    for member in members:
        open_count = int(
            (await db.scalar(
                select(func.count(Conversation.id)).where(
                    *_with_scope(
                        [
                            Conversation.account_id == account_id,
                            Conversation.assigned_membership_id == member.id,
                            Conversation.status == ConversationStatus.OPEN,
                            Conversation.deleted_at.is_(None),
                        ],
                        scope,
                        channel_column=Conversation.channel_id,
                    )
                )
            ))
            or 0
        )
        closed = int(
            (await db.scalar(
                select(func.count(Conversation.id)).where(
                    *_with_scope(
                        [
                            Conversation.account_id == account_id,
                            Conversation.assigned_membership_id == member.id,
                            Conversation.status == ConversationStatus.CLOSED,
                            Conversation.closed_at >= since,
                            Conversation.closed_at < until,
                        ],
                        scope,
                        channel_column=Conversation.channel_id,
                    )
                )
            ))
            or 0
        )
        assigned_conversations = list(
            (
                await db.execute(
                    select(Conversation).where(
                        *_with_scope(
                            [
                                Conversation.account_id == account_id,
                                Conversation.assigned_membership_id == member.id,
                                Conversation.created_at >= since,
                                Conversation.created_at < until,
                                Conversation.deleted_at.is_(None),
                            ],
                            scope,
                            channel_column=Conversation.channel_id,
                        )
                    )
                )
            ).scalars().all()
        )
        with_first = [c for c in assigned_conversations if c.first_response_at]
        first_response_avg = None
        if with_first:
            deltas = [
                (c.first_response_at - c.created_at).total_seconds() / 60
                for c in with_first
                if c.first_response_at
            ]
            first_response_avg = round(sum(deltas) / len(deltas), 1) if deltas else None
        sla_compliant = 0
        if with_first:
            sla_compliant = sum(
                1
                for c in with_first
                if c.first_response_at
                and (c.first_response_at - c.created_at).total_seconds() / 60 <= SLA_FIRST_RESPONSE_MINUTES
            )
        sla_compliance_pct = round(sla_compliant / len(with_first) * 100, 1) if with_first else None

        ratings = list(
            (
                await db.execute(
                    select(ConversationRating)
                    .join(Conversation, Conversation.id == ConversationRating.conversation_id)
                    .where(
                        *_with_scope(
                            [
                                Conversation.account_id == account_id,
                                Conversation.assigned_membership_id == member.id,
                                ConversationRating.created_at >= since,
                            ],
                            scope,
                            channel_column=Conversation.channel_id,
                        )
                    )
                )
            ).scalars().all()
        )
        csat_avg = round(sum(r.score for r in ratings) / len(ratings), 2) if ratings else None

        deals_won = int(
            (await db.scalar(
                select(func.count(Deal.id)).where(
                    Deal.account_id == account_id,
                    Deal.assigned_membership_id == member.id,
                    Deal.stage == "won",
                    Deal.updated_at >= since,
                )
            ))
            or 0
        )

        results.append({
            "membership_id": str(member.id),
            "user_name": member.user.full_name if member.user else "—",
            "role": member.role.value,
            "open_conversations": open_count,
            "closed_conversations": closed,
            "first_response_avg_minutes": first_response_avg,
            "sla_compliance_pct": sla_compliance_pct,
            "csat_average": csat_avg,
            "csat_count": len(ratings),
            "deals_won": deals_won,
        })
    results.sort(key=lambda item: (-item["closed_conversations"], item["user_name"]))
    return results


async def sla_metrics(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 7,
    scope: ReportScope | None = None,
) -> dict:
    since, _, until = _window(days, scope)
    conversations = list(
        (
            await db.execute(
                select(Conversation).where(
                    *_with_scope(
                        [
                            Conversation.account_id == account_id,
                            Conversation.created_at >= since,
                            Conversation.created_at < until,
                            Conversation.deleted_at.is_(None),
                        ],
                        scope,
                        channel_column=Conversation.channel_id,
                        membership_column=Conversation.assigned_membership_id,
                    )
                )
            )
        ).scalars().all()
    )
    with_first_response = [c for c in conversations if c.first_response_at]
    avg_first_response_minutes = None
    sla_compliance_pct = None
    if with_first_response:
        deltas = [
            (c.first_response_at - c.created_at).total_seconds() / 60
            for c in with_first_response
            if c.first_response_at
        ]
        avg_first_response_minutes = round(sum(deltas) / len(deltas), 1) if deltas else None
        compliant = sum(1 for d in deltas if d <= SLA_FIRST_RESPONSE_MINUTES)
        sla_compliance_pct = round(compliant / len(deltas) * 100, 1) if deltas else None
    closed = [c for c in conversations if c.closed_at]
    avg_resolution_minutes = None
    if closed:
        deltas = [(c.closed_at - c.created_at).total_seconds() / 60 for c in closed if c.closed_at]
        avg_resolution_minutes = round(sum(deltas) / len(deltas), 1) if deltas else None
    breaches = sum(
        1
        for c in conversations
        if c.status == ConversationStatus.OPEN
        and c.last_message_at
        and (datetime.now(UTC) - c.last_message_at).total_seconds() / 60 > SLA_FIRST_RESPONSE_MINUTES
    )
    return {
        "period_days": days,
        "total_conversations": len(conversations),
        "first_response_avg_minutes": avg_first_response_minutes,
        "resolution_avg_minutes": avg_resolution_minutes,
        "sla_compliance_pct": sla_compliance_pct,
        "sla_breaches_open": breaches,
        "sla_target_first_response_minutes": SLA_FIRST_RESPONSE_MINUTES,
        "sla_target_resolution_minutes": SLA_RESOLUTION_MINUTES,
    }


async def live_dashboard(
    db: AsyncSession,
    *,
    account_id: UUID,
    scope: ReportScope | None = None,
) -> dict:
    open_count = int(
        (await db.scalar(
            select(func.count(Conversation.id)).where(
                *_with_scope(
                    [
                        Conversation.account_id == account_id,
                        Conversation.status == ConversationStatus.OPEN,
                        Conversation.deleted_at.is_(None),
                    ],
                    scope,
                    channel_column=Conversation.channel_id,
                    membership_column=Conversation.assigned_membership_id,
                )
            )
        ))
        or 0
    )
    waiting_team = int(
        (await db.scalar(
            select(func.count(Conversation.id)).where(
                *_with_scope(
                    [
                        Conversation.account_id == account_id,
                        Conversation.status == ConversationStatus.OPEN,
                        Conversation.deleted_at.is_(None),
                        Conversation.last_message_at.is_not(None),
                    ],
                    scope,
                    channel_column=Conversation.channel_id,
                    membership_column=Conversation.assigned_membership_id,
                )
            )
        ))
        or 0
    )
    start_of_day = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    messages_today = int(
        (await db.scalar(
            select(func.count(Message.id))
            .join(Conversation, Conversation.id == Message.conversation_id)
            .where(Conversation.account_id == account_id, Message.created_at >= start_of_day)
        ))
        or 0
    )
    inbound_today = int(
        (await db.scalar(
            select(func.count(Message.id)).where(
                Message.account_id == account_id,
                Message.direction == MessageDirection.INBOUND,
                Message.created_at >= start_of_day,
            )
        ))
        or 0
    )
    outbound_today = int(
        (await db.scalar(
            select(func.count(Message.id)).where(
                Message.account_id == account_id,
                Message.direction == MessageDirection.OUTBOUND,
                Message.created_at >= start_of_day,
            )
        ))
        or 0
    )
    return {
        "open_conversations": open_count,
        "waiting_team_reply": waiting_team,
        "messages_today": messages_today,
        "inbound_today": inbound_today,
        "outbound_today": outbound_today,
        "timestamp": datetime.now(UTC).isoformat(),
    }


async def analytics_overview(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    since, prev_since, now = _window(days, scope)

    async def count_messages(start: datetime, end: datetime, direction: MessageDirection | None = None) -> int:
        clauses = [
            Message.account_id == account_id,
            Message.created_at >= start,
            Message.created_at < end,
        ]
        if direction is not None:
            clauses.append(Message.direction == direction)
        if scope is not None and scope.channel_id is not None:
            clauses.append(Message.channel_id == scope.channel_id)
        membership = _membership_clause(Conversation.assigned_membership_id, scope)
        query = select(func.count(Message.id))
        if membership is not None:
            query = query.join(Conversation, Conversation.id == Message.conversation_id).where(*clauses, membership)
        else:
            query = query.where(*clauses)
        return int((await db.scalar(query)) or 0)

    async def count_conversations(start: datetime, end: datetime) -> int:
        return int(
            (await db.scalar(
                select(func.count(Conversation.id)).where(
                    *_with_scope(
                        [
                            Conversation.account_id == account_id,
                            Conversation.created_at >= start,
                            Conversation.created_at < end,
                            Conversation.deleted_at.is_(None),
                        ],
                        scope,
                        channel_column=Conversation.channel_id,
                        membership_column=Conversation.assigned_membership_id,
                    )
                )
            ))
            or 0
        )

    async def count_new_contacts(start: datetime, end: datetime) -> int:
        clauses = [
            Contact.account_id == account_id,
            Contact.created_at >= start,
            Contact.created_at < end,
            Contact.deleted_at.is_(None),
        ]
        if scope is not None and scope.channel_id is not None:
            clauses.append(Contact.channel_id == scope.channel_id)
        return int((await db.scalar(select(func.count(Contact.id)).where(*clauses))) or 0)

    async def count_deals_won(start: datetime, end: datetime) -> float:
        clauses = [
            Deal.account_id == account_id,
            Deal.stage == "won",
            Deal.updated_at >= start,
            Deal.updated_at < end,
        ]
        membership = _membership_clause(Deal.assigned_membership_id, scope)
        if membership is not None:
            clauses.append(membership)
        rows = list((await db.execute(select(Deal).where(*clauses))).scalars().all())
        return round(sum(float(d.amount or 0) for d in rows), 3)

    current = {
        "messages_inbound": await count_messages(since, now, MessageDirection.INBOUND),
        "messages_outbound": await count_messages(since, now, MessageDirection.OUTBOUND),
        "conversations": await count_conversations(since, now),
        "new_contacts": await count_new_contacts(since, now),
        "revenue_won": await count_deals_won(since, now),
    }
    previous = {
        "messages_inbound": await count_messages(prev_since, since, MessageDirection.INBOUND),
        "messages_outbound": await count_messages(prev_since, since, MessageDirection.OUTBOUND),
        "conversations": await count_conversations(prev_since, since),
        "new_contacts": await count_new_contacts(prev_since, since),
        "revenue_won": await count_deals_won(prev_since, since),
    }
    changes = {key: _pct_change(current[key], previous[key]) for key in current}
    sla = await sla_metrics(db, account_id=account_id, days=days, scope=scope)
    from app.services.csat import csat_metrics

    csat = await csat_metrics(db, account_id=account_id, days=days)
    live = await live_dashboard(db, account_id=account_id, scope=scope)
    return {
        "period_days": days,
        "current": current,
        "previous": previous,
        "changes_pct": changes,
        "sla": sla,
        "csat": csat,
        "live": live,
    }


async def message_time_series(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    since, _, now = _window(days, scope)
    membership = _membership_clause(Conversation.assigned_membership_id, scope)
    statement = select(
        func.date(Message.created_at).label("day"),
        Message.direction,
        func.count(Message.id).label("count"),
    ).where(
        *_with_scope(
            [Message.account_id == account_id, Message.created_at >= since, Message.created_at < now],
            scope,
            channel_column=Message.channel_id,
        )
    )
    if membership is not None:
        statement = statement.join(Conversation, Conversation.id == Message.conversation_id).where(membership)
    rows = list(
        (
            await db.execute(
                statement.group_by(func.date(Message.created_at), Message.direction).order_by(func.date(Message.created_at))
            )
        ).all()
    )
    by_day: dict[str, dict[str, int]] = {}
    cursor = since.date()
    end = now.date()
    while cursor <= end:
        by_day[cursor.isoformat()] = {"inbound": 0, "outbound": 0}
        cursor += timedelta(days=1)
    for row in rows:
        day_key = row.day.isoformat() if hasattr(row.day, "isoformat") else str(row.day)
        if day_key not in by_day:
            by_day[day_key] = {"inbound": 0, "outbound": 0}
        direction = row.direction.value if hasattr(row.direction, "value") else str(row.direction)
        if direction == MessageDirection.INBOUND.value:
            by_day[day_key]["inbound"] = int(row.count)
        else:
            by_day[day_key]["outbound"] = int(row.count)
    series = [{"date": day, **counts} for day, counts in sorted(by_day.items())]
    return {"period_days": days, "series": series}


async def activity_heatmap(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    since, _, now = _window(days, scope)
    membership = _membership_clause(Conversation.assigned_membership_id, scope)
    statement = select(
        extract("dow", Message.created_at).label("dow"),
        extract("hour", Message.created_at).label("hour"),
        func.count(Message.id).label("count"),
    ).where(
        *_with_scope(
            [Message.account_id == account_id, Message.created_at >= since, Message.created_at < now],
            scope,
            channel_column=Message.channel_id,
        )
    )
    if membership is not None:
        statement = statement.join(Conversation, Conversation.id == Message.conversation_id).where(membership)
    rows = list(
        (
            await db.execute(
                statement.group_by(extract("dow", Message.created_at), extract("hour", Message.created_at))
            )
        ).all()
    )
    matrix = [[0 for _ in range(24)] for _ in range(7)]
    peak = 0
    for row in rows:
        dow = int(row.dow)
        hour = int(row.hour)
        count = int(row.count)
        matrix[dow][hour] = count
        peak = max(peak, count)
    return {"period_days": days, "matrix": matrix, "peak": peak}


async def customer_funnel(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    since, _, _ = _window(days, scope)
    contact_clauses = [Contact.account_id == account_id, Contact.deleted_at.is_(None)]
    if scope is not None and scope.channel_id is not None:
        contact_clauses.append(Contact.channel_id == scope.channel_id)
    total_contacts = int(
        (await db.scalar(select(func.count(Contact.id)).where(*contact_clauses)))
        or 0
    )
    new_contacts = int(
        (await db.scalar(
            select(func.count(Contact.id)).where(*contact_clauses, Contact.created_at >= since)
        ))
        or 0
    )
    with_conversation = int(
        (await db.scalar(
            select(func.count(func.distinct(Conversation.contact_id))).where(
                *_with_scope(
                    [
                        Conversation.account_id == account_id,
                        Conversation.deleted_at.is_(None),
                        Conversation.created_at >= since,
                    ],
                    scope,
                    channel_column=Conversation.channel_id,
                    membership_column=Conversation.assigned_membership_id,
                )
            )
        ))
        or 0
    )
    two_way_rows = list(
        (
            await db.execute(
                select(Conversation.contact_id)
                .join(Message, Message.conversation_id == Conversation.id)
                .where(
                    *_with_scope(
                        [
                            Conversation.account_id == account_id,
                            Conversation.created_at >= since,
                            Conversation.deleted_at.is_(None),
                        ],
                        scope,
                        channel_column=Conversation.channel_id,
                        membership_column=Conversation.assigned_membership_id,
                    )
                )
                .group_by(Conversation.contact_id)
                .having(
                    func.sum(case((Message.direction == MessageDirection.INBOUND, 1), else_=0)) > 0,
                    func.sum(case((Message.direction == MessageDirection.OUTBOUND, 1), else_=0)) > 0,
                )
            )
        ).all()
    )
    two_way = len(two_way_rows)
    deal_scope = []
    membership = _membership_clause(Deal.assigned_membership_id, scope)
    if membership is not None:
        deal_scope.append(membership)
    deals_created = int(
        (await db.scalar(
            select(func.count(Deal.id)).where(
                Deal.account_id == account_id, Deal.created_at >= since, *deal_scope
            )
        ))
        or 0
    )
    deals_won = int(
        (await db.scalar(
            select(func.count(Deal.id)).where(
                Deal.account_id == account_id,
                Deal.stage == "won",
                Deal.updated_at >= since,
                *deal_scope,
            )
        ))
        or 0
    )
    return {
        "period_days": days,
        "total_contacts": total_contacts,
        "new_contacts": new_contacts,
        "with_conversation": with_conversation,
        "two_way_engaged": two_way,
        "deals_created": deals_created,
        "deals_won": deals_won,
        "funnel": [
            {"stage": "contacts", "label": "عملاء", "count": total_contacts},
            {"stage": "new", "label": "جدد", "count": new_contacts},
            {"stage": "conversation", "label": "محادثة", "count": with_conversation},
            {"stage": "two_way", "label": "تجاوب ثنائي", "count": two_way},
            {"stage": "deal", "label": "صفقة", "count": deals_created},
            {"stage": "won", "label": "فوز", "count": deals_won},
        ],
    }


async def campaign_analytics(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    since, _, until = _window(days, scope)
    campaign_clauses = [
        Campaign.account_id == account_id,
        Campaign.created_at >= since,
        Campaign.created_at < until,
    ]
    if scope is not None and scope.user_ids is not None:
        if not scope.user_ids:
            campaign_clauses.append(false())
        else:
            campaign_clauses.append(Campaign.created_by_user_id.in_(scope.user_ids))
    query = select(Campaign)
    if scope is not None and scope.channel_id is not None:
        query = query.join(WhatsAppAccount, WhatsAppAccount.id == Campaign.whatsapp_account_id)
        campaign_clauses.append(WhatsAppAccount.channel_id == scope.channel_id)
    campaigns = list((await db.execute(query.where(*campaign_clauses))).scalars().all())
    total_recipients = 0
    sent = delivered = read = failed = 0
    campaign_rows = []
    for campaign in campaigns:
        recipients = list(
            (
                await db.execute(
                    select(CampaignRecipient).where(CampaignRecipient.campaign_id == campaign.id)
                )
            ).scalars().all()
        )
        tallied = tally_statuses([recipient.status for recipient in recipients])
        c_total = tallied["recipients"]
        c_sent = tallied["sent"]
        c_delivered = tallied["delivered"]
        c_read = tallied["read"]
        c_failed = tallied["failed"]
        total_recipients += c_total
        sent += c_sent
        delivered += c_delivered
        read += c_read
        failed += c_failed
        campaign_rows.append({
            "id": str(campaign.id),
            "name": campaign.name,
            "status": campaign.status.value if hasattr(campaign.status, "value") else str(campaign.status),
            "recipients": c_total,
            "sent": c_sent,
            "delivered": c_delivered,
            "read": c_read,
            "failed": c_failed,
            "delivery_rate": rate(c_delivered, c_sent),
            "read_rate": rate(c_read, c_delivered),
        })
    campaign_rows.sort(key=lambda item: (-item["recipients"], item["name"]))
    delivery_rate = rate(delivered, sent)
    read_rate = rate(read, delivered)
    return {
        "period_days": days,
        "summary": {
            "campaigns": len(campaigns),
            "recipients": total_recipients,
            "sent": sent,
            "delivered": delivered,
            "read": read,
            "failed": failed,
            "delivery_rate": delivery_rate,
            "read_rate": read_rate,
        },
        "campaigns": campaign_rows,
    }


async def revenue_analytics(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    since, prev_since, now = _window(days, scope)
    deal_clauses = [Deal.account_id == account_id]
    membership = _membership_clause(Deal.assigned_membership_id, scope)
    if membership is not None:
        deal_clauses.append(membership)
    deals = list((await db.execute(select(Deal).where(*deal_clauses))).scalars().all())
    open_deals = [d for d in deals if d.stage not in ("won", "lost")]
    won_period = [d for d in deals if d.stage == "won" and d.updated_at and d.updated_at >= since]
    won_prev = [
        d for d in deals
        if d.stage == "won" and d.updated_at and prev_since <= d.updated_at < since
    ]
    pipeline_value = round(sum(float(d.amount or 0) for d in open_deals), 3)
    won_value = round(sum(float(d.amount or 0) for d in won_period), 3)
    won_value_prev = round(sum(float(d.amount or 0) for d in won_prev), 3)
    by_stage = {stage: len([d for d in deals if d.stage == stage]) for stage in DEAL_STAGES}
    velocity_days = None
    won_with_dates = [
        d for d in won_period
        if d.created_at and d.updated_at
    ]
    if won_with_dates:
        deltas = [(d.updated_at - d.created_at).days for d in won_with_dates]
        velocity_days = round(sum(deltas) / len(deltas), 1)
    forecast = round(
        sum(float(d.amount or 0) * (d.probability or 0) / 100 for d in open_deals),
        3,
    )
    return {
        "period_days": days,
        "pipeline_value": pipeline_value,
        "won_value": won_value,
        "won_value_change_pct": _pct_change(won_value, won_value_prev),
        "open_deals": len(open_deals),
        "won_count": len(won_period),
        "velocity_days": velocity_days,
        "forecast": forecast,
        "by_stage": by_stage,
        "funnel": [{"stage": s, "count": by_stage.get(s, 0)} for s in DEAL_STAGES],
    }


def _insight(
    *,
    level: str,
    code: str,
    title: str,
    message: str,
    action_path: str | None,
    params: dict | None = None,
) -> dict:
    return {
        "level": level,
        "code": code,
        "title": title,
        "message": message,
        "title_key": f"analyticsUi.serverInsights.{code}.title",
        "message_key": f"analyticsUi.serverInsights.{code}.message",
        "params": params or {},
        "action_path": action_path,
    }


async def analytics_insights(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    overview = await analytics_overview(db, account_id=account_id, days=days, scope=scope)
    sla = overview["sla"]
    csat = overview["csat"]
    campaigns = await campaign_analytics(db, account_id=account_id, days=days, scope=scope)
    agents = await agent_performance(db, account_id=account_id, days=days, scope=scope)
    insights: list[dict] = []

    if sla.get("first_response_avg_minutes") and sla["first_response_avg_minutes"] > SLA_FIRST_RESPONSE_MINUTES:
        insights.append(_insight(
            level="warning",
            code="sla_slow",
            title="أول رد أبطأ من الهدف",
            message=f"متوسط أول رد {sla['first_response_avg_minutes']} دقيقة (الهدف {SLA_FIRST_RESPONSE_MINUTES} د).",
            action_path="/inbox",
            params={"minutes": sla["first_response_avg_minutes"], "target": SLA_FIRST_RESPONSE_MINUTES},
        ))
    if sla.get("sla_breaches_open", 0) > 0:
        insights.append(_insight(
            level="critical",
            code="sla_breach",
            title="محادثات تجاوزت SLA",
            message=f"{sla['sla_breaches_open']} محادثة مفتوحة تجاوزت وقت الرد المستهدف.",
            action_path="/inbox",
            params={"count": sla["sla_breaches_open"]},
        ))
    if csat.get("average_score") and csat["average_score"] < 3.5:
        insights.append(_insight(
            level="warning",
            code="csat_low",
            title="رضا العملاء منخفض",
            message=f"متوسط CSAT {csat['average_score']} — راجع جودة الردود.",
            action_path="/analytics?tab=team",
            params={"score": csat["average_score"]},
        ))
    if campaigns["summary"].get("delivery_rate") is not None and campaigns["summary"]["delivery_rate"] < 85:
        insights.append(_insight(
            level="warning",
            code="campaign_delivery",
            title="معدل تسليم الحملات منخفض",
            message=f"معدل التسليم {campaigns['summary']['delivery_rate']}% — تحقق من القوالب والأرقام.",
            action_path="/campaigns",
            params={"rate": campaigns["summary"]["delivery_rate"]},
        ))
    change = overview["changes_pct"].get("revenue_won")
    if change is not None and change > 10:
        insights.append(_insight(
            level="success",
            code="revenue_up",
            title="إيرادات في ارتفاع",
            message=f"قيمة الصفقات الرابحة ارتفعت {change}% مقارنة بالفترة السابقة.",
            action_path="/crm",
            params={"change": change},
        ))
    elif change is not None and change < -10:
        insights.append(_insight(
            level="warning",
            code="revenue_down",
            title="إيرادات في انخفاض",
            message=f"قيمة الصفقات الرابحة انخفضت {abs(change)}% — راجع pipeline.",
            action_path="/crm",
            params={"change": abs(change)},
        ))

    slow_agents = [
        a for a in agents
        if a.get("first_response_avg_minutes") and a["first_response_avg_minutes"] > SLA_FIRST_RESPONSE_MINUTES * 1.5
    ]
    if slow_agents:
        names = "، ".join(a["user_name"] for a in slow_agents[:3])
        insights.append(_insight(
            level="info",
            code="agent_slow",
            title="موظفون يحتاجون دعم",
            message=f"أبطأ رد: {names}.",
            action_path="/analytics?tab=team",
            params={"names": names},
        ))

    top_agent = next((a for a in agents if a.get("csat_average")), None)
    if top_agent and top_agent.get("csat_average", 0) >= 4.5:
        insights.append(_insight(
            level="success",
            code="top_agent",
            title="أفضل أداء",
            message=f"{top_agent['user_name']} CSAT {top_agent['csat_average']} — أعلى تقييم.",
            action_path="/analytics?tab=team",
            params={"name": top_agent["user_name"], "score": top_agent["csat_average"]},
        ))

    if not insights:
        insights.append(_insight(
            level="success",
            code="all_good",
            title="الأداء مستقر",
            message="لا توجد تنبيهات حرجة في هذه الفترة.",
            action_path=None,
        ))

    return {"period_days": days, "insights": insights}


async def dashboard_analytics(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int = 30,
    scope: ReportScope | None = None,
) -> dict:
    """Account-wide executive dashboard aggregating overview, channels, MAC, and campaigns."""
    from app.services.channels import get_channel_stats
    from app.services.mac_tracking import current_cycle_month

    overview = await analytics_overview(db, account_id=account_id, days=days, scope=scope)
    time_series = await message_time_series(db, account_id=account_id, days=days, scope=scope)
    campaigns = await campaign_analytics(db, account_id=account_id, days=days, scope=scope)
    channel_stats = await get_channel_stats(db, account_id)

    since, _, now = _period_bounds(days)
    active_channels = sum(
        1 for c in channel_stats
        if str(c.get("channel_status", "")).lower() == "active"
    )
    total_mac = sum(int(c.get("mac_count") or 0) for c in channel_stats)
    cycle = channel_stats[0].get("mac_cycle_month") if channel_stats else current_cycle_month()

    total_contacts = int(
        (await db.scalar(
            select(func.count(Contact.id)).where(
                Contact.account_id == account_id, Contact.deleted_at.is_(None)
            )
        ))
        or 0
    )

    channel_ids = [c["channel_id"] for c in channel_stats]
    channel_names = {str(c["channel_id"]): c["channel_name"] for c in channel_stats}
    channel_orgs = {str(c["channel_id"]): c.get("organization_name") for c in channel_stats}

    period_by_channel: dict[str, dict[str, int]] = {}
    if channel_ids:
        period_rows = list(
            (
                await db.execute(
                    select(
                        Message.channel_id,
                        Message.direction,
                        func.count(Message.id).label("count"),
                    )
                    .where(
                        Message.account_id == account_id,
                        Message.channel_id.in_(channel_ids),
                        Message.created_at >= since,
                    )
                    .group_by(Message.channel_id, Message.direction)
                )
            ).all()
        )
        for row in period_rows:
            cid = str(row.channel_id)
            if cid not in period_by_channel:
                period_by_channel[cid] = {"inbound": 0, "outbound": 0, "total": 0}
            direction = row.direction.value if hasattr(row.direction, "value") else str(row.direction)
            count = int(row.count)
            if direction == MessageDirection.INBOUND.value:
                period_by_channel[cid]["inbound"] = count
            else:
                period_by_channel[cid]["outbound"] = count
            period_by_channel[cid]["total"] = period_by_channel[cid]["inbound"] + period_by_channel[cid]["outbound"]

    channel_comparison = []
    for cid, counts in period_by_channel.items():
        stat = next((c for c in channel_stats if str(c["channel_id"]) == cid), None)
        channel_comparison.append({
            "channel_id": cid,
            "channel_name": channel_names.get(cid, "—"),
            "organization_name": channel_orgs.get(cid),
            "inbound": counts["inbound"],
            "outbound": counts["outbound"],
            "total": counts["total"],
            "mac_count": int(stat.get("mac_count") or 0) if stat else 0,
            "quality_rating": stat.get("quality_rating") if stat else None,
        })
    channel_comparison.sort(key=lambda item: (-item["total"], item["channel_name"]))
    top_channels = channel_comparison[:10]

    mac_trend_rows = list(
        (
            await db.execute(
                select(
                    func.date_trunc("day", MonthlyActiveContact.first_activity_at).label("day"),
                    func.count(MonthlyActiveContact.id).label("count"),
                )
                .where(
                    MonthlyActiveContact.account_id == account_id,
                    MonthlyActiveContact.cycle_month == cycle,
                )
                .group_by("day")
                .order_by("day")
            )
        ).all()
    )
    mac_trend = [
        {
            "date": row.day.date().isoformat() if hasattr(row.day, "date") else str(row.day)[:10],
            "count": int(row.count),
        }
        for row in mac_trend_rows
    ]

    campaign_chart = [
        {"name": "مُسلّم", "value": campaigns["summary"].get("delivered") or 0},
        {"name": "مقروء", "value": campaigns["summary"].get("read") or 0},
        {"name": "فشل", "value": campaigns["summary"].get("failed") or 0},
    ]

    recent_rows = list(
        (
            await db.execute(
                select(Conversation, Contact, Channel)
                .join(Contact, Contact.id == Conversation.contact_id)
                .join(Channel, Channel.id == Conversation.channel_id)
                .where(
                    Conversation.account_id == account_id,
                    Conversation.deleted_at.is_(None),
                )
                .order_by(Conversation.last_message_at.desc().nullslast(), Conversation.updated_at.desc())
                .limit(10)
            )
        ).all()
    )
    recent_activity = []
    for conv, contact, channel in recent_rows:
        recent_activity.append({
            "conversation_id": str(conv.id),
            "contact_name": contact.display_name or contact.phone or "—",
            "channel_name": channel.name,
            "status": conv.status.value if hasattr(conv.status, "value") else str(conv.status),
            "last_message_at": conv.last_message_at.isoformat() if conv.last_message_at else None,
        })

    insights_data = await analytics_insights(db, account_id=account_id, days=days, scope=scope)

    return {
        "period_days": days,
        "summary": {
            "messages_inbound": overview["current"]["messages_inbound"],
            "messages_outbound": overview["current"]["messages_outbound"],
            "messages_total": overview["current"]["messages_inbound"] + overview["current"]["messages_outbound"],
            "active_channels": active_channels,
            "total_channels": len(channel_stats),
            "mac_total": total_mac,
            "mac_cycle_month": cycle,
            "campaigns_sent": campaigns["summary"].get("sent") or 0,
            "campaigns_count": campaigns["summary"].get("campaigns") or 0,
            "total_contacts": total_contacts,
            "new_contacts": overview["current"]["new_contacts"],
            "open_conversations": overview["live"]["open_conversations"],
            "waiting_team_reply": overview["live"]["waiting_team_reply"],
            "first_response_avg_minutes": overview["sla"].get("first_response_avg_minutes"),
            "sla_compliance_pct": overview["sla"].get("sla_compliance_pct"),
            "csat_average": overview["csat"].get("average_score"),
        },
        "changes_pct": overview["changes_pct"],
        "message_series": time_series["series"],
        "channel_comparison": channel_comparison[:8],
        "mac_trend": mac_trend,
        "campaign_summary": campaigns["summary"],
        "campaign_chart": campaign_chart,
        "top_channels": top_channels,
        "recent_activity": recent_activity,
        "insights_preview": (insights_data.get("insights") or [])[:3],
    }

