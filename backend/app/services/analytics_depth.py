"""Read-only analytics that the overview endpoints did not return.

Every number comes from a stored row. Missing cost stays null.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import false, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ai_activity_event import AiActivityEvent
from app.models.ai_agent_settings import AiAgentSettings
from app.models.campaign import Campaign
from app.models.campaign_recipient import CampaignRecipient, CampaignRecipientStatus
from app.models.catalog_order import CatalogOrder, CatalogOrderStatus
from app.models.channel import Channel
from app.models.contact import Contact
from app.models.conversation import Conversation
from app.models.conversation_event import ConversationEvent
from app.models.conversation_note import ConversationNote
from app.models.deal import Deal
from app.models.membership import Membership
from app.models.message import Message, MessageDirection
from app.models.team import Team
from app.models.team_member import TeamMember
from app.models.tracked_link import LinkClick, TrackedLink
from app.models.user import User
from app.models.whatsapp_account import WhatsAppAccount
from app.services.analytics import ReportScope, agent_performance, build_scope
from app.services.analytics_metrics import (
    average_wait_by_hour,
    campaign_return,
    is_transfer_note,
    next_outbound_waits,
    DELIVERED_STATUSES,
    SENT_STATUSES,
    rate,
    rfm_segments,
    rollup_teams,
    summarize_texts,
    usage_totals,
    count_reopens,
)
from app.services.campaign_failure_reasons import classify_campaign_failure

TEXT_LIMIT = 4000
MESSAGE_LIMIT = 20000


async def load_report_scope(
    db: AsyncSession,
    *,
    account_id: UUID,
    days: int,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    channel_id: UUID | None = None,
    team_id: UUID | None = None,
    membership_id: UUID | None = None,
) -> ReportScope:
    if channel_id is not None:
        channel = await db.get(Channel, channel_id)
        if channel is None or channel.account_id != account_id or channel.deleted_at is not None:
            raise ValueError("CHANNEL_NOT_FOUND")
    membership_ids = None
    user_ids = None
    if team_id is not None:
        team = await db.get(Team, team_id)
        if team is None or team.account_id != account_id:
            raise ValueError("TEAM_NOT_FOUND")
        membership_ids = list(
            (
                await db.execute(select(TeamMember.membership_id).where(TeamMember.team_id == team_id))
            ).scalars().all()
        )
        if membership_ids:
            user_ids = list(
                (
                    await db.execute(
                        select(Membership.user_id).where(
                            Membership.account_id == account_id,
                            Membership.id.in_(membership_ids),
                        )
                    )
                ).scalars().all()
            )
        else:
            user_ids = []
    if membership_id is not None:
        member = await db.get(Membership, membership_id)
        if member is None or member.account_id != account_id:
            raise ValueError("MEMBER_NOT_FOUND")
        if membership_ids is None or membership_id in membership_ids:
            membership_ids = [membership_id]
            user_ids = [member.user_id]
        else:
            membership_ids = []
            user_ids = []
    if date_from is not None and date_from.tzinfo is None:
        date_from = date_from.replace(tzinfo=UTC)
    if date_to is not None and date_to.tzinfo is None:
        date_to = date_to.replace(tzinfo=UTC)
    return build_scope(
        days,
        date_from=date_from,
        date_to=date_to,
        channel_id=channel_id,
        membership_ids=membership_ids,
        user_ids=user_ids,
    )


def _direction(value: object) -> str:
    raw = getattr(value, "value", value)
    return str(raw or "")


async def _member_options(db: AsyncSession, account_id: UUID) -> list[dict]:
    rows = list(
        (
            await db.execute(
                select(Membership, User.full_name)
                .join(User, User.id == Membership.user_id)
                .where(Membership.account_id == account_id)
                .order_by(User.full_name)
            )
        ).all()
    )
    return [
        {"id": str(member.id), "name": name or "—", "user_id": str(member.user_id)}
        for member, name in rows
    ]


async def _filter_options(db: AsyncSession, account_id: UUID) -> dict:
    channels = list(
        (
            await db.execute(
                select(Channel, WhatsAppAccount)
                .outerjoin(WhatsAppAccount, WhatsAppAccount.channel_id == Channel.id)
                .where(Channel.account_id == account_id, Channel.deleted_at.is_(None))
                .order_by(Channel.name)
            )
        ).all()
    )
    teams = list(
        (
            await db.execute(
                select(Team).where(Team.account_id == account_id).order_by(Team.name)
            )
        ).scalars().all()
    )
    return {
        "channels": [
            {
                "id": str(channel.id),
                "name": channel.name,
                "whatsapp_account_id": str(account.id) if account else None,
                "phone": account.display_phone_number if account else None,
            }
            for channel, account in channels
        ],
        "teams": [{"id": str(team.id), "name": team.name} for team in teams],
        "members": await _member_options(db, account_id),
    }


def _message_filters(account_id: UUID, scope: ReportScope):
    clauses = [
        Message.account_id == account_id,
        Message.created_at >= scope.since,
        Message.created_at < scope.until,
    ]
    if scope.channel_id is not None:
        clauses.append(Message.channel_id == scope.channel_id)
    if scope.membership_ids is not None:
        if not scope.membership_ids:
            clauses.append(false())
        else:
            clauses.append(
                Message.conversation_id.in_(
                    select(Conversation.id).where(
                        Conversation.account_id == account_id,
                        Conversation.assigned_membership_id.in_(scope.membership_ids),
                    )
                )
            )
    return clauses


async def analytics_depth(db: AsyncSession, *, account_id: UUID, scope: ReportScope) -> dict:
    options = await _filter_options(db, account_id)
    message_rows = list(
        (
            await db.execute(
                select(Message.conversation_id, Message.direction, Message.created_at, Message.text_body, Message.status, Message.channel_id)
                .where(*_message_filters(account_id, scope))
                .order_by(Message.conversation_id, Message.created_at)
                .limit(MESSAGE_LIMIT + 1)
            )
        ).all()
    )
    truncated = len(message_rows) > MESSAGE_LIMIT
    message_rows = message_rows[:MESSAGE_LIMIT]

    ordered = [
        (str(row.conversation_id), _direction(row.direction), row.created_at)
        for row in message_rows
        if row.conversation_id is not None
    ]
    waits = next_outbound_waits(ordered)
    outbound_conversations = {
        item[0] for item in ordered if item[1] == MessageDirection.OUTBOUND.value
    }
    inbound_conversations = {
        item[0] for item in ordered if item[1] == MessageDirection.INBOUND.value
    }
    replied = outbound_conversations & inbound_conversations

    inbound_texts = [
        row.text_body
        for row in message_rows
        if _direction(row.direction) == MessageDirection.INBOUND.value and row.text_body
    ]
    text_truncated = truncated or len(inbound_texts) > TEXT_LIMIT
    inbound_texts = inbound_texts[:TEXT_LIMIT]
    text_summary = summarize_texts(inbound_texts)

    numbers = await _delivery_by_number(db, account_id, scope)
    failures = await _failure_reasons(db, account_id, scope)
    clicks, clicks_scoped = await _link_clicks(db, account_id, scope)
    reopens = await _reopens(db, account_id, scope)
    transfers = await _transfers(db, account_id, scope)
    tone = await _tone(db, account_id, text_summary["emotions"])
    ai = await _ai_usage(db, account_id, scope)
    purchases = await _purchases(db, account_id, scope)
    attributed = await _attributed_return(db, account_id, scope)
    agents = await agent_performance(db, account_id=account_id, days=scope.days, scope=scope)
    teams = await _teams(db, account_id, agents)

    return {
        "period_days": scope.days,
        "reply_rate": rate(len(replied), len(outbound_conversations)),
        "outbound_conversations": len(outbound_conversations),
        "replied_conversations": len(replied),
        "link_clicks": clicks,
        "link_clicks_scoped": clicks_scoped,
        "failure_reasons": failures,
        "delivery_by_number": numbers,
        "wait_by_hour": average_wait_by_hour(waits),
        "wait_truncated": truncated,
        "reopens": reopens,
        "transfers": transfers,
        "topics": text_summary["topics"],
        "complaints": text_summary["complaints"],
        "questions": text_summary["questions"],
        "repeated_questions": text_summary["repeated_questions"],
        "text_sample": text_summary["sample_size"],
        "text_truncated": text_truncated,
        "tone": tone,
        "ai": ai,
        "purchases": purchases,
        "campaign_return": attributed,
        "teams": teams,
        "options": options,
    }


async def _delivery_by_number(db: AsyncSession, account_id: UUID, scope: ReportScope) -> list[dict]:
    clauses = [
        Message.account_id == account_id,
        Message.created_at >= scope.since,
        Message.created_at < scope.until,
        Message.direction == MessageDirection.OUTBOUND,
        WhatsAppAccount.account_id == account_id,
    ]
    if scope.channel_id is not None:
        clauses.append(WhatsAppAccount.channel_id == scope.channel_id)
    if scope.membership_ids is not None:
        if not scope.membership_ids:
            clauses.append(false())
        else:
            clauses.append(
                Message.conversation_id.in_(
                    select(Conversation.id).where(
                        Conversation.assigned_membership_id.in_(scope.membership_ids)
                    )
                )
            )
    rows = list(
        (
            await db.execute(
                select(
                    WhatsAppAccount.display_phone_number,
                    WhatsAppAccount.verified_name,
                    Message.status,
                    func.count(Message.id),
                )
                .join(WhatsAppAccount, WhatsAppAccount.channel_id == Message.channel_id)
                .where(*clauses)
                .group_by(WhatsAppAccount.display_phone_number, WhatsAppAccount.verified_name, Message.status)
            )
        ).all()
    )
    grouped: dict[str, dict] = {}
    for phone, name, status, count in rows:
        item = grouped.setdefault(
            phone,
            {"phone": phone, "name": name, "sent": 0, "delivered": 0, "read": 0, "failed": 0},
        )
        value = _direction(status)
        amount = int(count)
        if value in SENT_STATUSES:
            item["sent"] += amount
        if value in DELIVERED_STATUSES:
            item["delivered"] += amount
        if value == "read":
            item["read"] += amount
        if value == "failed":
            item["failed"] += amount
    result = []
    for item in grouped.values():
        result.append({
            "phone": item["phone"],
            "name": item["name"],
            "sent": item["sent"],
            "delivered": item["delivered"],
            "read": item["read"],
            "failed": item["failed"],
            "delivery_rate": rate(item["delivered"], item["sent"]),
        })
    result.sort(key=lambda row: (-row["sent"], row["phone"] or ""))
    return result


async def _failure_reasons(db: AsyncSession, account_id: UUID, scope: ReportScope) -> list[dict]:
    clauses = [
        Campaign.account_id == account_id,
        Campaign.created_at >= scope.since,
        Campaign.created_at < scope.until,
        CampaignRecipient.status == CampaignRecipientStatus.FAILED,
    ]
    if scope.channel_id is not None:
        clauses.append(WhatsAppAccount.channel_id == scope.channel_id)
    if scope.user_ids is not None:
        if not scope.user_ids:
            clauses.append(false())
        else:
            clauses.append(Campaign.created_by_user_id.in_(scope.user_ids))
    rows = list(
        (
            await db.execute(
                select(CampaignRecipient.error_message, func.count(CampaignRecipient.id))
                .join(Campaign, Campaign.id == CampaignRecipient.campaign_id)
                .join(WhatsAppAccount, WhatsAppAccount.id == Campaign.whatsapp_account_id)
                .where(*clauses)
                .group_by(CampaignRecipient.error_message)
            )
        ).all()
    )
    counts: dict[str, int] = {}
    for error_message, count in rows:
        code = classify_campaign_failure(error_message).value
        counts[code] = counts.get(code, 0) + int(count)
    return [{"code": code, "count": count} for code, count in sorted(counts.items(), key=lambda item: -item[1])]


async def _link_clicks(db: AsyncSession, account_id: UUID, scope: ReportScope) -> tuple[int, bool]:
    clicks = int(
        (
            await db.scalar(
                select(func.count(LinkClick.id))
                .join(TrackedLink, TrackedLink.id == LinkClick.tracked_link_id)
                .where(
                    TrackedLink.account_id == account_id,
                    LinkClick.created_at >= scope.since,
                    LinkClick.created_at < scope.until,
                )
            )
        )
        or 0
    )
    scoped = scope.channel_id is None and scope.membership_ids is None
    return clicks, scoped


async def _reopens(db: AsyncSession, account_id: UUID, scope: ReportScope) -> int:
    clauses = [
        Conversation.account_id == account_id,
        ConversationEvent.created_at >= scope.since,
        ConversationEvent.created_at < scope.until,
        ConversationEvent.event_type == "conversation_updated",
    ]
    if scope.channel_id is not None:
        clauses.append(Conversation.channel_id == scope.channel_id)
    if scope.membership_ids is not None:
        if not scope.membership_ids:
            return 0
        clauses.append(Conversation.assigned_membership_id.in_(scope.membership_ids))
    rows = list(
        (
            await db.execute(
                select(ConversationEvent.conversation_id, ConversationEvent.data)
                .join(Conversation, Conversation.id == ConversationEvent.conversation_id)
                .where(*clauses)
                .order_by(ConversationEvent.created_at)
            )
        ).all()
    )
    events = []
    for conversation_id, data in rows:
        status = (data or {}).get("status") if isinstance(data, dict) else None
        events.append((str(conversation_id), status if isinstance(status, str) else None))
    return count_reopens(events)


async def _transfers(db: AsyncSession, account_id: UUID, scope: ReportScope) -> int:
    clauses = [
        Conversation.account_id == account_id,
        ConversationNote.created_at >= scope.since,
        ConversationNote.created_at < scope.until,
        ConversationNote.body.contains("[تسليم بين الموظفين]"),
    ]
    if scope.channel_id is not None:
        clauses.append(Conversation.channel_id == scope.channel_id)
    if scope.membership_ids is not None:
        if not scope.membership_ids:
            return 0
        clauses.append(Conversation.assigned_membership_id.in_(scope.membership_ids))
    notes = list(
        (
            await db.execute(
                select(ConversationNote.body)
                .join(Conversation, Conversation.id == ConversationNote.conversation_id)
                .where(*clauses)
            )
        ).scalars().all()
    )
    return sum(1 for body in notes if is_transfer_note(body))


async def _tone(db: AsyncSession, account_id: UUID, emotions: dict[str, int]) -> dict:
    settings = (
        await db.execute(select(AiAgentSettings).where(AiAgentSettings.account_id == account_id))
    ).scalar_one_or_none()
    enabled = bool(settings and settings.agent_enabled and settings.local_engine_enabled)
    return {
        "enabled": enabled,
        "estimate": True,
        "method": "local_lexicon",
        **emotions,
    }


async def _ai_usage(db: AsyncSession, account_id: UUID, scope: ReportScope) -> dict:
    clauses = [
        AiActivityEvent.account_id == account_id,
        AiActivityEvent.created_at >= scope.since,
        AiActivityEvent.created_at < scope.until,
    ]
    if scope.channel_id is not None:
        clauses.append(AiActivityEvent.channel_id == scope.channel_id)
    rows = list(
        (
            await db.execute(
                select(AiActivityEvent.outcome, AiActivityEvent.meta_json).where(*clauses)
            )
        ).all()
    )
    events = []
    for outcome, meta in rows:
        usage = (meta or {}).get("llm_usage") if isinstance(meta, dict) else None
        events.append({"outcome": outcome, "llm_usage": usage})
    return usage_totals(events)


async def _purchases(db: AsyncSession, account_id: UUID, scope: ReportScope) -> dict:
    clauses = [
        CatalogOrder.account_id == account_id,
        CatalogOrder.status != CatalogOrderStatus.CANCELLED,
        CatalogOrder.created_at >= scope.since,
        CatalogOrder.created_at < scope.until,
    ]
    if scope.channel_id is not None:
        clauses.append(CatalogOrder.channel_id == scope.channel_id)
    if scope.membership_ids is not None:
        if not scope.membership_ids:
            clauses.append(false())
        else:
            clauses.append(
                CatalogOrder.contact_id.in_(
                    select(Conversation.contact_id).where(
                        Conversation.account_id == account_id,
                        Conversation.assigned_membership_id.in_(scope.membership_ids),
                    )
                )
            )
    rows = list(
        (
            await db.execute(
                select(CatalogOrder.contact_id, CatalogOrder.subtotal, CatalogOrder.currency, CatalogOrder.created_at)
                .where(*clauses)
            )
        ).all()
    )
    currency = rows[0].currency if rows else None
    summary = rfm_segments(
        [(str(row.contact_id), float(row.subtotal or 0), row.created_at) for row in rows],
        now=scope.until,
    )
    summary["currency"] = currency
    return summary


async def _attributed_return(db: AsyncSession, account_id: UUID, scope: ReportScope) -> dict:
    won_clauses = [
        Deal.account_id == account_id,
        Deal.stage == "won",
        Deal.updated_at >= scope.since,
        Deal.updated_at < scope.until,
        Contact.source_campaign_id.is_not(None),
    ]
    if scope.membership_ids is not None:
        if not scope.membership_ids:
            won_clauses.append(false())
        else:
            won_clauses.append(Deal.assigned_membership_id.in_(scope.membership_ids))
    won_value = float(
        (
            await db.scalar(
                select(func.coalesce(func.sum(Deal.amount), 0))
                .join(Contact, Contact.id == Deal.contact_id)
                .where(*won_clauses)
            )
        )
        or 0
    )
    purchase_clauses = [
        CatalogOrder.account_id == account_id,
        CatalogOrder.status != CatalogOrderStatus.CANCELLED,
        CatalogOrder.created_at >= scope.since,
        CatalogOrder.created_at < scope.until,
        Contact.source_campaign_id.is_not(None),
    ]
    if scope.channel_id is not None:
        purchase_clauses.append(CatalogOrder.channel_id == scope.channel_id)
    purchase_value = float(
        (
            await db.scalar(
                select(func.coalesce(func.sum(CatalogOrder.subtotal), 0))
                .join(Contact, Contact.id == CatalogOrder.contact_id)
                .where(*purchase_clauses)
            )
        )
        or 0
    )
    return campaign_return(won_value, purchase_value, None)


async def _teams(db: AsyncSession, account_id: UUID, agents: list[dict]) -> list[dict]:
    rows = list(
        (
            await db.execute(
                select(Team.id, Team.name, TeamMember.membership_id)
                .join(TeamMember, TeamMember.team_id == Team.id)
                .where(Team.account_id == account_id)
            )
        ).all()
    )
    grouped: dict[str, tuple[str, set[str]]] = {}
    for team_id, name, membership_id in rows:
        key = str(team_id)
        current = grouped.setdefault(key, (name, set()))
        current[1].add(str(membership_id))
    teams = [(key, name, members) for key, (name, members) in grouped.items()]
    return rollup_teams(agents, teams)
