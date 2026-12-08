"""Read-only campaign reporting layer.

Aggregates campaign / recipient / message rows already written by the sending
engine and webhooks. Nothing here writes to the database, enqueues jobs or
calls Meta.

Metric definitions (shared by the list, drawer and reports):
  sent       recipients whose status is sent, delivered or read
  delivered  recipients whose status is delivered or read
  read       recipients whose status is read
  failed     recipients whose status is failed
  skipped    recipients whose status is skipped (kept apart from failed)
  pending    recipients whose status is pending, queued or sending
  delivery_rate = delivered / sent * 100
  read_rate     = read / delivered * 100
Replies are not attributed to campaigns (no reliable link is stored), so
reply metrics are always ``None`` with ``reply_available = False``.
"""

from __future__ import annotations

import csv
import io
import re
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import and_, asc, cast, desc, func, or_, select, String
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models.campaign import Campaign, CampaignStatus
from app.models.campaign_recipient import CampaignRecipient, CampaignRecipientStatus
from app.models.channel import Channel
from app.models.contact import Contact
from app.models.membership import Membership
from app.models.message import Message
from app.models.organization import Organization
from app.models.outbox_event import OutboxEvent
from app.models.user import User
from app.models.whatsapp_account import WhatsAppAccount
from app.models.whatsapp_template import WhatsAppTemplate
from app.services.campaign_failure_reasons import (
    classify_campaign_failure,
    failure_reason_label,
)

ArchiveScope = Literal["active", "archived", "all"]
Interval = Literal["day", "week", "month"]

CAMPAIGN_STATUSES: tuple[str, ...] = tuple(status.value for status in CampaignStatus)

SENT_STATUSES = (
    CampaignRecipientStatus.SENT.value,
    CampaignRecipientStatus.DELIVERED.value,
    CampaignRecipientStatus.READ.value,
)
DELIVERED_STATUSES = (
    CampaignRecipientStatus.DELIVERED.value,
    CampaignRecipientStatus.READ.value,
)
PENDING_STATUSES = (
    CampaignRecipientStatus.PENDING.value,
    CampaignRecipientStatus.QUEUED.value,
    CampaignRecipientStatus.SENDING.value,
)
RECIPIENT_FILTERS: dict[str, tuple[str, ...]] = {
    "sent": (CampaignRecipientStatus.SENT.value,),
    "delivered": (CampaignRecipientStatus.DELIVERED.value,),
    "read": (CampaignRecipientStatus.READ.value,),
    "failed": (CampaignRecipientStatus.FAILED.value,),
    "skipped": (CampaignRecipientStatus.SKIPPED.value,),
    "pending": PENDING_STATUSES,
}
KNOWN_RECIPIENT_STATUSES = tuple(status.value for status in CampaignRecipientStatus)

SORT_FIELDS = {
    "created_at",
    "name",
    "status",
    "scheduled_at",
    "started_at",
    "completed_at",
    "recipients",
    "sent",
    "delivered",
    "read",
    "failed",
}

EXPORT_ROW_LIMIT = 10_000
CALENDAR_EVENT_LIMIT = 1_000
_ERROR_CODE_RE = re.compile(r"\b(\d{4,6})\b")


class CampaignFilters:
    def __init__(
        self,
        *,
        search: str | None = None,
        statuses: list[str] | None = None,
        whatsapp_account_ids: list[UUID] | None = None,
        template_ids: list[UUID] | None = None,
        created_by_user_id: UUID | None = None,
        campaign_id: str | None = None,
        error_text: str | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        archive: ArchiveScope = "active",
        tz: str | None = None,
    ) -> None:
        self.search = (search or "").strip() or None
        self.statuses = [s for s in (statuses or []) if s in CAMPAIGN_STATUSES]
        self.whatsapp_account_ids = whatsapp_account_ids or []
        self.template_ids = template_ids or []
        self.created_by_user_id = created_by_user_id
        self.campaign_id = (campaign_id or "").strip().lower() or None
        self.error_text = (error_text or "").strip() or None
        self.date_from = date_from
        self.date_to = date_to
        self.archive: ArchiveScope = archive if archive in ("active", "archived", "all") else "active"
        self.tz = tz


def rate(numerator: int | None, denominator: int | None) -> float | None:
    if numerator is None or not denominator:
        return None
    return round(numerator / denominator * 100, 1)


def _metrics_payload(row: Any) -> dict:
    recipients = int(row.recipients or 0)
    sent = int(row.sent or 0)
    delivered = int(row.delivered or 0)
    read = int(row.read or 0)
    return {
        "recipients": recipients,
        "sent": sent,
        "delivered": delivered,
        "read": read,
        "failed": int(row.failed or 0),
        "skipped": int(row.skipped or 0),
        "pending": int(row.pending or 0),
        "replied": None,
        "delivery_rate": rate(delivered, sent),
        "read_rate": rate(read, delivered),
        "reply_rate": None,
        "reply_available": False,
    }


def _status_count_columns(model=CampaignRecipient) -> list:
    return [
        func.count(model.id).label("recipients"),
        func.count(model.id).filter(model.status.in_(SENT_STATUSES)).label("sent"),
        func.count(model.id).filter(model.status.in_(DELIVERED_STATUSES)).label("delivered"),
        func.count(model.id).filter(model.status == CampaignRecipientStatus.READ.value).label("read"),
        func.count(model.id).filter(model.status == CampaignRecipientStatus.FAILED.value).label("failed"),
        func.count(model.id).filter(model.status == CampaignRecipientStatus.SKIPPED.value).label("skipped"),
        func.count(model.id).filter(model.status.in_(PENDING_STATUSES)).label("pending"),
    ]


def _per_campaign_metrics_subquery(campaign_ids):
    """Recipient counts per campaign, restricted to ``campaign_ids`` (list or subquery)."""
    return (
        select(CampaignRecipient.campaign_id.label("campaign_id"), *_status_count_columns())
        .where(CampaignRecipient.campaign_id.in_(campaign_ids))
        .group_by(CampaignRecipient.campaign_id)
        .subquery("campaign_metrics")
    )


async def resolve_timezone(db: AsyncSession, account_id: UUID, requested: str | None) -> ZoneInfo:
    if requested:
        try:
            return ZoneInfo(requested)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    tz_name = (
        await db.execute(
            select(Organization.timezone)
            .where(Organization.account_id == account_id)
            .order_by(Organization.created_at.asc())
            .limit(1)
        )
    ).scalar_one_or_none()
    try:
        return ZoneInfo(tz_name or "Asia/Kuwait")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("Asia/Kuwait")


def _local_day_bounds(tz: ZoneInfo, date_from: date | None, date_to: date | None) -> tuple[datetime | None, datetime | None]:
    start = datetime.combine(date_from, time.min, tzinfo=tz).astimezone(UTC) if date_from else None
    end = (
        datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz).astimezone(UTC)
        if date_to
        else None
    )
    return start, end


def campaign_activity_at():
    """The date a campaign is placed on: actual start, else schedule, else creation."""
    return func.coalesce(Campaign.started_at, Campaign.scheduled_at, Campaign.created_at)


async def _scope_clauses(db: AsyncSession, account_id: UUID, membership: Membership | None) -> list:
    clauses: list = [Campaign.account_id == account_id]
    if membership is not None:
        from app.services.membership_access import campaign_list_filters

        clauses.extend(
            await campaign_list_filters(db, account_id=account_id, membership=membership)
        )
    return clauses


def _filter_clauses(
    filters: CampaignFilters,
    tz: ZoneInfo,
    *,
    include_status: bool = True,
    include_dates: bool = True,
) -> list:
    clauses: list = []
    if filters.archive == "active":
        clauses.append(Campaign.archived_at.is_(None))
    elif filters.archive == "archived":
        clauses.append(Campaign.archived_at.is_not(None))
    if include_status and filters.statuses:
        clauses.append(Campaign.status.in_(filters.statuses))
    if filters.whatsapp_account_ids:
        clauses.append(Campaign.whatsapp_account_id.in_(filters.whatsapp_account_ids))
    if filters.template_ids:
        clauses.append(Campaign.template_id.in_(filters.template_ids))
    if filters.created_by_user_id:
        clauses.append(Campaign.created_by_user_id == filters.created_by_user_id)
    if filters.campaign_id:
        clauses.append(cast(Campaign.id, String).ilike(f"{filters.campaign_id}%"))
    if filters.search:
        needle = f"%{filters.search}%"
        searched_template = aliased(WhatsAppTemplate)
        template_match = (
            select(searched_template.id)
            .where(searched_template.id == Campaign.template_id, searched_template.name.ilike(needle))
            .correlate(Campaign)
            .exists()
        )
        clauses.append(
            or_(
                Campaign.name.ilike(needle),
                cast(Campaign.id, String).ilike(f"{filters.search.lower()}%"),
                template_match,
            )
        )
    if filters.error_text:
        clauses.append(
            select(CampaignRecipient.id)
            .where(
                CampaignRecipient.campaign_id == Campaign.id,
                CampaignRecipient.status == CampaignRecipientStatus.FAILED.value,
                CampaignRecipient.error_message.ilike(f"%{filters.error_text}%"),
            )
            .correlate(Campaign)
            .exists()
        )
    if include_dates:
        start, end = _local_day_bounds(tz, filters.date_from, filters.date_to)
        if start is not None:
            clauses.append(campaign_activity_at() >= start)
        if end is not None:
            clauses.append(campaign_activity_at() < end)
    return clauses


async def campaign_summary(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership | None,
    filters: CampaignFilters,
) -> dict:
    tz = await resolve_timezone(db, account_id, filters.tz)
    scope = await _scope_clauses(db, account_id, membership)

    filtered_ids = select(Campaign.id).where(*scope, *_filter_clauses(filters, tz))
    campaigns_total = (
        await db.execute(select(func.count()).select_from(filtered_ids.subquery()))
    ).scalar_one()

    totals_row = (
        await db.execute(
            select(
                *_status_count_columns(),
                func.count(func.distinct(CampaignRecipient.contact_id)).label("unique_contacts"),
                func.count(func.distinct(CampaignRecipient.contact_id))
                .filter(CampaignRecipient.status.in_(DELIVERED_STATUSES))
                .label("unique_delivered_contacts"),
            ).where(CampaignRecipient.campaign_id.in_(filtered_ids))
        )
    ).one()

    # Tab counters keep every status visible: they honour all filters except status.
    status_rows = (
        await db.execute(
            select(Campaign.status, func.count(Campaign.id))
            .where(*scope, *_filter_clauses(filters, tz, include_status=False))
            .group_by(Campaign.status)
        )
    ).all()
    status_counts = {status: 0 for status in CAMPAIGN_STATUSES}
    for status, count in status_rows:
        key = status.value if hasattr(status, "value") else str(status)
        status_counts[key] = status_counts.get(key, 0) + int(count)

    metrics = _metrics_payload(totals_row)
    return {
        "campaigns": int(campaigns_total),
        **metrics,
        "unique_contacts": int(totals_row.unique_contacts or 0),
        "unique_delivered_contacts": int(totals_row.unique_delivered_contacts or 0),
        "status_counts": status_counts,
        "status_counts_total": sum(status_counts.values()),
        "timezone": str(tz),
        "generated_at": datetime.now(UTC),
    }


def _bucket_start(value: date, interval: Interval) -> date:
    if interval == "week":
        return value - timedelta(days=value.weekday())
    if interval == "month":
        return value.replace(day=1)
    return value


def _next_bucket(value: date, interval: Interval) -> date:
    if interval == "week":
        return value + timedelta(days=7)
    if interval == "month":
        return (value.replace(day=28) + timedelta(days=4)).replace(day=1)
    return value + timedelta(days=1)


async def campaign_performance_series(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership | None,
    filters: CampaignFilters,
    interval: Interval = "day",
) -> dict:
    """Messages grouped by the date they were sent (``last_attempt_at``).

    Delivered/read are the *current known status* of messages sent in each
    bucket — not the time the delivery or read happened (not stored).
    """
    if interval not in ("day", "week", "month"):
        interval = "day"
    tz = await resolve_timezone(db, account_id, filters.tz)
    scope = await _scope_clauses(db, account_id, membership)
    today = datetime.now(tz).date()
    date_to = filters.date_to or today
    date_from = filters.date_from or (date_to - timedelta(days=29))
    start, end = _local_day_bounds(tz, date_from, date_to)

    sent_at = func.coalesce(CampaignRecipient.last_attempt_at, Campaign.started_at)
    local_day = func.date(func.timezone(str(tz), sent_at))
    rows = (
        await db.execute(
            select(
                local_day.label("day"),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status.in_(SENT_STATUSES)).label("sent"),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status.in_(DELIVERED_STATUSES)).label("delivered"),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status == CampaignRecipientStatus.READ.value).label("read"),
                func.count(CampaignRecipient.id).filter(CampaignRecipient.status == CampaignRecipientStatus.FAILED.value).label("failed"),
            )
            .join(Campaign, Campaign.id == CampaignRecipient.campaign_id)
            .where(
                *scope,
                *_filter_clauses(filters, tz, include_dates=False),
                CampaignRecipient.status.in_((*SENT_STATUSES, CampaignRecipientStatus.FAILED.value)),
                sent_at.is_not(None),
                sent_at >= start,
                sent_at < end,
            )
            .group_by(local_day)
        )
    ).all()

    buckets: dict[date, dict[str, int]] = {}
    cursor = _bucket_start(date_from, interval)
    while cursor <= date_to:
        buckets[cursor] = {"sent": 0, "delivered": 0, "read": 0, "failed": 0}
        cursor = _next_bucket(cursor, interval)
    for row in rows:
        if row.day is None:
            continue
        key = _bucket_start(row.day, interval)
        bucket = buckets.setdefault(key, {"sent": 0, "delivered": 0, "read": 0, "failed": 0})
        bucket["sent"] += int(row.sent or 0)
        bucket["delivered"] += int(row.delivered or 0)
        bucket["read"] += int(row.read or 0)
        bucket["failed"] += int(row.failed or 0)

    return {
        "interval": interval,
        "basis": "sending_date",
        "timezone": str(tz),
        "date_from": date_from,
        "date_to": date_to,
        "points": [{"date": key, **values} for key, values in sorted(buckets.items())],
        "reply_available": False,
    }


def _list_select(metrics):
    creator = aliased(User)
    return (
        select(
            Campaign,
            WhatsAppAccount.display_phone_number,
            WhatsAppAccount.verified_name,
            WhatsAppAccount.channel_id,
            Channel.name.label("channel_name"),
            Channel.type.label("channel_type"),
            WhatsAppTemplate.name.label("template_name"),
            WhatsAppTemplate.language.label("template_language"),
            creator.full_name.label("created_by_name"),
            metrics.c.recipients,
            metrics.c.sent,
            metrics.c.delivered,
            metrics.c.read,
            metrics.c.failed,
            metrics.c.skipped,
            metrics.c.pending,
        )
        .outerjoin(metrics, metrics.c.campaign_id == Campaign.id)
        .outerjoin(WhatsAppAccount, WhatsAppAccount.id == Campaign.whatsapp_account_id)
        .outerjoin(Channel, Channel.id == WhatsAppAccount.channel_id)
        .outerjoin(WhatsAppTemplate, WhatsAppTemplate.id == Campaign.template_id)
        .outerjoin(creator, creator.id == Campaign.created_by_user_id)
    )


def _enum_value(value: Any) -> Any:
    return value.value if hasattr(value, "value") else value


def _serialize_list_row(row: Any) -> dict:
    campaign: Campaign = row[0]
    return {
        "id": campaign.id,
        "name": campaign.name,
        "status": _enum_value(campaign.status),
        "archived_at": campaign.archived_at,
        "created_at": campaign.created_at,
        "updated_at": campaign.updated_at,
        "scheduled_at": campaign.scheduled_at,
        "started_at": campaign.started_at,
        "completed_at": campaign.completed_at,
        "approved_at": campaign.approved_at,
        "paused_at": campaign.paused_at,
        "requires_approval": campaign.requires_approval,
        "organization_id": campaign.organization_id,
        "whatsapp_account_id": campaign.whatsapp_account_id,
        "template_id": campaign.template_id,
        "parent_campaign_id": campaign.parent_campaign_id,
        "follow_up_type": campaign.follow_up_type,
        "include_opt_out_option": campaign.include_opt_out_option,
        "channel": {
            "id": row.channel_id,
            "name": row.channel_name,
            "type": _enum_value(row.channel_type) or "whatsapp",
            "display_phone_number": row.display_phone_number,
            "verified_name": row.verified_name,
        },
        "template": {"name": row.template_name, "language": row.template_language},
        "created_by_user_id": campaign.created_by_user_id,
        "created_by_name": row.created_by_name,
        "metrics": _metrics_payload(row),
    }


METRIC_SORTS = {"recipients", "sent", "delivered", "read", "failed"}


def _sort_clause(metrics, sort: str, order: str):
    direction = asc if order == "asc" else desc
    if sort not in SORT_FIELDS or (metrics is None and sort in METRIC_SORTS):
        sort = "created_at"
    if sort in METRIC_SORTS:
        column = func.coalesce(getattr(metrics.c, sort), 0)
    else:
        column = getattr(Campaign, sort)
    return [direction(column).nulls_last(), desc(Campaign.created_at), desc(Campaign.id)]


async def list_campaigns_page(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership | None,
    filters: CampaignFilters,
    page: int = 1,
    page_size: int = 25,
    sort: str = "created_at",
    order: str = "desc",
) -> dict:
    page = max(page, 1)
    page_size = min(max(page_size, 1), 100)
    tz = await resolve_timezone(db, account_id, filters.tz)
    scope = await _scope_clauses(db, account_id, membership)
    where = [*scope, *_filter_clauses(filters, tz)]

    total = (
        await db.execute(select(func.count(Campaign.id)).where(*where))
    ).scalar_one()
    if sort in METRIC_SORTS:
        metrics = _per_campaign_metrics_subquery(select(Campaign.id).where(*where))
        page_query = _list_select(metrics).where(*where)
    else:
        page_ids = list(
            (
                await db.execute(
                    select(Campaign.id)
                    .where(*where)
                    .order_by(*_sort_clause(None, sort, order))
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            ).scalars()
        )
        if not page_ids:
            page_ids = [None]
        metrics = _per_campaign_metrics_subquery(page_ids)
        page_query = _list_select(metrics).where(Campaign.id.in_(page_ids))
    rows = (
        await db.execute(
            page_query
            .order_by(*_sort_clause(metrics, sort, order))
            .offset((page - 1) * page_size if sort in METRIC_SORTS else 0)
            .limit(page_size)
        )
    ).all()
    return {
        "items": [_serialize_list_row(row) for row in rows],
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "has_running": any(_enum_value(row[0].status) == CampaignStatus.RUNNING.value for row in rows),
        "generated_at": datetime.now(UTC),
    }


EXPORT_COLUMNS: list[tuple[str, str]] = [
    ("id", "Campaign ID"),
    ("name", "Campaign Name"),
    ("status", "Status"),
    ("channel", "Channel"),
    ("whatsapp_number", "WhatsApp Number"),
    ("template", "Template"),
    ("recipients", "Recipients"),
    ("sent", "Sent"),
    ("delivered", "Delivered"),
    ("read", "Read"),
    ("failed", "Failed"),
    ("skipped", "Skipped"),
    ("pending", "Pending"),
    ("delivery_rate", "Delivery Rate %"),
    ("read_rate", "Read Rate %"),
    ("replies", "Replies"),
    ("created_by", "Created By"),
    ("created_at", "Created At"),
    ("scheduled_at", "Scheduled At"),
    ("started_at", "Started At"),
    ("completed_at", "Completed At"),
    ("archived", "Archived"),
]


def _fmt_local(value: datetime | None, tz: ZoneInfo) -> str:
    if value is None:
        return ""
    return value.astimezone(tz).strftime("%Y-%m-%d %H:%M")


async def export_campaigns(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership | None,
    filters: CampaignFilters,
    sort: str = "created_at",
    order: str = "desc",
    ids: list[UUID] | None = None,
    fmt: Literal["csv", "xlsx"] = "csv",
) -> bytes:
    tz = await resolve_timezone(db, account_id, filters.tz)
    scope = await _scope_clauses(db, account_id, membership)
    where = [*scope, *_filter_clauses(filters, tz)]
    if ids:
        where.append(Campaign.id.in_(ids))
    metrics = _per_campaign_metrics_subquery(select(Campaign.id).where(*where))
    rows = (
        await db.execute(
            _list_select(metrics)
            .where(*where)
            .order_by(*_sort_clause(metrics, sort, order))
            .limit(EXPORT_ROW_LIMIT)
        )
    ).all()
    records: list[list[Any]] = []
    for row in rows:
        item = _serialize_list_row(row)
        m = item["metrics"]
        records.append([
            str(item["id"]),
            item["name"],
            item["status"],
            item["channel"]["name"] or "",
            item["channel"]["display_phone_number"] or "",
            item["template"]["name"] or "",
            m["recipients"],
            m["sent"],
            m["delivered"],
            m["read"],
            m["failed"],
            m["skipped"],
            m["pending"],
            "" if m["delivery_rate"] is None else m["delivery_rate"],
            "" if m["read_rate"] is None else m["read_rate"],
            "N/A",
            item["created_by_name"] or "",
            _fmt_local(item["created_at"], tz),
            _fmt_local(item["scheduled_at"], tz),
            _fmt_local(item["started_at"], tz),
            _fmt_local(item["completed_at"], tz),
            "yes" if item["archived_at"] else "no",
        ])
    header = [label for _, label in EXPORT_COLUMNS]
    if fmt == "xlsx":
        from openpyxl import Workbook

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Campaigns"
        sheet.append(header)
        for record in records:
            sheet.append(record)
        buffer = io.BytesIO()
        workbook.save(buffer)
        return buffer.getvalue()
    text = io.StringIO()
    writer = csv.writer(text)
    writer.writerow(header)
    writer.writerows(records)
    return ("\ufeff" + text.getvalue()).encode("utf-8")


async def _load_campaign(
    db: AsyncSession, *, account_id: UUID, campaign_id: UUID, membership: Membership | None
) -> Campaign:
    from app.services.campaigns import get_campaign

    return await get_campaign(
        db, account_id=account_id, campaign_id=campaign_id, membership=membership
    )


async def campaign_details(
    db: AsyncSession,
    *,
    account_id: UUID,
    campaign_id: UUID,
    membership: Membership | None,
) -> dict:
    await _load_campaign(db, account_id=account_id, campaign_id=campaign_id, membership=membership)
    metrics = _per_campaign_metrics_subquery([campaign_id])
    row = (
        await db.execute(_list_select(metrics).where(Campaign.id == campaign_id, Campaign.account_id == account_id))
    ).one()
    item = _serialize_list_row(row)
    campaign: Campaign = row[0]

    approver_name = None
    if campaign.approved_by_user_id:
        approver_name = (
            await db.execute(select(User.full_name).where(User.id == campaign.approved_by_user_id))
        ).scalar_one_or_none()
    parent = None
    if campaign.parent_campaign_id:
        parent_row = (
            await db.execute(
                select(Campaign.id, Campaign.name).where(
                    Campaign.id == campaign.parent_campaign_id, Campaign.account_id == account_id
                )
            )
        ).first()
        if parent_row:
            parent = {"id": parent_row.id, "name": parent_row.name}
    unique_contacts = (
        await db.execute(
            select(func.count(func.distinct(CampaignRecipient.contact_id))).where(
                CampaignRecipient.campaign_id == campaign_id
            )
        )
    ).scalar_one()
    m = item["metrics"]
    processed = m["recipients"] - m["pending"]
    item.update({
        "approved_by_name": approver_name,
        "cancelled_reason": campaign.cancelled_reason,
        "max_recipients": campaign.max_recipients,
        "last_heartbeat_at": campaign.last_heartbeat_at,
        "parent_campaign": parent,
        "unique_contacts": int(unique_contacts or 0),
        "progress": {
            "processed": processed,
            "total": m["recipients"],
            "percent": rate(processed, m["recipients"]),
        },
        "audience_available": False,
        "labels_available": False,
        "generated_at": datetime.now(UTC),
    })
    return item


def _status_event_time(payload: dict | None, expected: str) -> datetime | None:
    if not isinstance(payload, dict):
        return None
    status_item = payload.get("delivery_status")
    if not isinstance(status_item, dict) or status_item.get("status") != expected:
        return None
    raw = status_item.get("timestamp")
    try:
        return datetime.fromtimestamp(int(raw), tz=UTC)
    except (TypeError, ValueError, OverflowError):
        return None


def _error_code(error_message: str | None) -> str | None:
    if not error_message:
        return None
    match = _ERROR_CODE_RE.search(error_message)
    return match.group(1) if match else None


async def campaign_recipients_page(
    db: AsyncSession,
    *,
    account_id: UUID,
    campaign_id: UUID,
    membership: Membership | None,
    status: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 25,
) -> dict:
    await _load_campaign(db, account_id=account_id, campaign_id=campaign_id, membership=membership)
    page = max(page, 1)
    page_size = min(max(page_size, 1), 100)
    where = [CampaignRecipient.campaign_id == campaign_id]
    if status in RECIPIENT_FILTERS:
        where.append(CampaignRecipient.status.in_(RECIPIENT_FILTERS[status]))
    elif status == "unknown":
        where.append(CampaignRecipient.status.not_in(KNOWN_RECIPIENT_STATUSES))
    needle = (search or "").strip()
    if needle:
        like = f"%{needle}%"
        where.append(or_(Contact.display_name.ilike(like), Contact.external_address.ilike(like)))

    base = select(CampaignRecipient.id).join(Contact, Contact.id == CampaignRecipient.contact_id).where(*where)
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = (
        await db.execute(
            select(CampaignRecipient, Contact, Message.id, Message.conversation_id, Message.provider_payload)
            .join(Contact, Contact.id == CampaignRecipient.contact_id)
            .outerjoin(
                Message,
                and_(
                    CampaignRecipient.external_message_id.is_not(None),
                    Message.external_message_id == CampaignRecipient.external_message_id,
                    Message.account_id == account_id,
                ),
            )
            .where(*where)
            .order_by(CampaignRecipient.last_attempt_at.desc().nulls_last(), Contact.external_address.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    items = []
    for recipient, contact, message_id, conversation_id, payload in rows:
        status_value = _enum_value(recipient.status)
        sent_at = recipient.last_attempt_at if status_value in SENT_STATUSES else None
        items.append({
            "recipient_id": recipient.id,
            "contact_id": contact.id,
            "display_name": contact.display_name,
            "phone": contact.external_address,
            "status": status_value,
            "attempted_at": recipient.last_attempt_at,
            "sent_at": sent_at,
            "delivered_at": _status_event_time(payload, "delivered"),
            "read_at": _status_event_time(payload, "read"),
            "replied_at": None,
            "error_message": recipient.error_message,
            "error_code": _error_code(recipient.error_message),
            "message_id": message_id,
            "conversation_id": conversation_id,
            "has_message_snapshot": message_id is not None,
        })
    counts_rows = (
        await db.execute(
            select(CampaignRecipient.status, func.count(CampaignRecipient.id))
            .where(CampaignRecipient.campaign_id == campaign_id)
            .group_by(CampaignRecipient.status)
        )
    ).all()
    raw_counts = {(_enum_value(s) or "unknown"): int(c) for s, c in counts_rows}
    filter_counts = {key: sum(raw_counts.get(s, 0) for s in values) for key, values in RECIPIENT_FILTERS.items()}
    filter_counts["all"] = sum(raw_counts.values())
    filter_counts["unknown"] = sum(c for s, c in raw_counts.items() if s not in KNOWN_RECIPIENT_STATUSES)
    return {
        "items": items,
        "total": int(total),
        "page": page,
        "page_size": page_size,
        "filter_counts": filter_counts,
        "reply_available": False,
    }


def _param_texts(send_components: Any, component_type: str) -> list[str]:
    if not isinstance(send_components, list):
        return []
    for component in send_components:
        if isinstance(component, dict) and str(component.get("type", "")).lower() == component_type:
            values = []
            for param in component.get("parameters") or []:
                if not isinstance(param, dict):
                    continue
                kind = param.get("type")
                if kind == "text":
                    values.append(str(param.get("text", "")))
                elif kind == "currency":
                    values.append(str((param.get("currency") or {}).get("fallback_value", "")))
                elif kind == "date_time":
                    values.append(str((param.get("date_time") or {}).get("fallback_value", "")))
                else:
                    values.append("")
            return values
    return []


def _header_media(send_components: Any) -> dict | None:
    if not isinstance(send_components, list):
        return None
    for component in send_components:
        if isinstance(component, dict) and str(component.get("type", "")).lower() == "header":
            for param in component.get("parameters") or []:
                if isinstance(param, dict) and param.get("type") in {"image", "video", "document"}:
                    media = param.get(param["type"]) or {}
                    return {
                        "type": param["type"],
                        "link": media.get("link"),
                        "filename": media.get("filename"),
                    }
    return None


def _fill(text: str | None, values: list[str]) -> str | None:
    if text is None:
        return None

    def repl(match: re.Match) -> str:
        key = match.group(1).strip()
        if key.isdigit():
            index = int(key) - 1
            if 0 <= index < len(values) and values[index]:
                return values[index]
        return match.group(0)

    return re.sub(r"\{\{\s*([^}]+?)\s*\}\}", repl, text)


def render_message_snapshot(components: Any, send_components: Any, fallback_body: str | None) -> dict:
    header = None
    body = None
    footer = None
    buttons: list[dict] = []
    body_values = _param_texts(send_components, "body")
    header_values = _param_texts(send_components, "header")
    for component in components if isinstance(components, list) else []:
        if not isinstance(component, dict):
            continue
        kind = str(component.get("type", "")).upper()
        if kind == "HEADER":
            fmt = str(component.get("format") or "TEXT").upper()
            header = {"format": fmt, "text": _fill(component.get("text"), header_values) if fmt == "TEXT" else None}
            if fmt in {"IMAGE", "VIDEO", "DOCUMENT"}:
                header["media"] = _header_media(send_components)
        elif kind == "BODY":
            body = _fill(component.get("text"), body_values)
        elif kind == "FOOTER":
            footer = component.get("text")
        elif kind == "BUTTONS":
            for button in component.get("buttons") or []:
                if isinstance(button, dict):
                    buttons.append({
                        "type": str(button.get("type") or "").upper(),
                        "text": button.get("text"),
                        "url": button.get("url"),
                        "phone_number": button.get("phone_number"),
                    })
    if body is None:
        body = fallback_body
    return {"header": header, "body": body, "footer": footer, "buttons": buttons}


async def campaign_message_preview(
    db: AsyncSession,
    *,
    account_id: UUID,
    campaign_id: UUID,
    membership: Membership | None,
    recipient_id: UUID | None = None,
) -> dict:
    campaign = await _load_campaign(db, account_id=account_id, campaign_id=campaign_id, membership=membership)
    candidates = (
        select(CampaignRecipient, Contact)
        .join(Contact, Contact.id == CampaignRecipient.contact_id)
        .where(CampaignRecipient.campaign_id == campaign_id, CampaignRecipient.external_message_id.is_not(None))
    )
    if recipient_id is not None:
        candidates = candidates.where(CampaignRecipient.id == recipient_id)
    else:
        candidates = candidates.order_by(CampaignRecipient.last_attempt_at.asc().nulls_last(), CampaignRecipient.id.asc())
    candidate_rows = (await db.execute(candidates.limit(20))).all()
    row = None
    if candidate_rows:
        by_external = {rec.external_message_id: (rec, contact) for rec, contact in candidate_rows}
        found = {
            message.external_message_id: message
            for message in (
                await db.execute(
                    select(Message).where(
                        Message.account_id == account_id,
                        Message.external_message_id.in_(list(by_external)),
                    )
                )
            ).scalars()
        }
        for rec, contact in candidate_rows:
            message = found.get(rec.external_message_id)
            if message is not None:
                row = (rec, contact, message)
                break

    if row is not None:
        recipient, contact, message = row
        payload = message.provider_payload if isinstance(message.provider_payload, dict) else {}
        components = payload.get("components")
        has_snapshot = isinstance(components, list) and len(components) > 0
        return {
            "source": "sent_message" if has_snapshot else "sent_message_text_only",
            "is_historical": True,
            "is_sample": True,
            "recipient": {
                "recipient_id": recipient.id,
                "display_name": contact.display_name,
                "phone": contact.external_address,
                "status": _enum_value(recipient.status),
            },
            "template_name": payload.get("template_name"),
            "language": payload.get("language_code"),
            "sent_at": message.created_at,
            "message_status": _enum_value(message.status),
            "rendered": render_message_snapshot(
                components if has_snapshot else [], payload.get("send_components"), message.text_body
            ),
        }

    if recipient_id is not None:
        raise ValueError("RECIPIENT_MESSAGE_NOT_FOUND")

    template = await db.get(WhatsAppTemplate, campaign.template_id)
    if template is None or template.account_id != account_id:
        return {"source": "unavailable", "is_historical": False, "is_sample": False, "rendered": None}
    return {
        "source": "current_template",
        "is_historical": False,
        "is_sample": False,
        "recipient": None,
        "template_name": template.name,
        "language": template.language,
        "sent_at": None,
        "message_status": None,
        "rendered": render_message_snapshot(template.components, None, template.body_text),
    }


_OUTBOX_EVENT_LABELS = {
    "campaign.archived": "archived",
    "campaign.unarchived": "unarchived",
    "campaign.deleted": "deleted",
}


async def campaign_activity_log(
    db: AsyncSession,
    *,
    account_id: UUID,
    campaign_id: UUID,
    membership: Membership | None,
) -> dict:
    """Timeline of events that are actually stored — not a full audit log."""
    campaign = await _load_campaign(db, account_id=account_id, campaign_id=campaign_id, membership=membership)
    user_ids = {uid for uid in (campaign.created_by_user_id, campaign.approved_by_user_id) if uid}
    names: dict[UUID, str] = {}
    if user_ids:
        for uid, name in (await db.execute(select(User.id, User.full_name).where(User.id.in_(user_ids)))).all():
            names[uid] = name

    status_value = _enum_value(campaign.status)
    events: list[dict] = [{
        "type": "created",
        "at": campaign.created_at,
        "actor": names.get(campaign.created_by_user_id),
        "actor_kind": "user",
        "source": "campaigns.created_at",
    }]
    if campaign.parent_campaign_id:
        events[0]["meta"] = {"parent_campaign_id": str(campaign.parent_campaign_id), "follow_up_type": campaign.follow_up_type}
    if campaign.scheduled_at:
        events.append({
            "type": "scheduled_for",
            "at": campaign.scheduled_at,
            "actor": None,
            "actor_kind": "system",
            "source": "campaigns.scheduled_at",
        })
    if campaign.approved_at:
        events.append({
            "type": "approved",
            "at": campaign.approved_at,
            "actor": names.get(campaign.approved_by_user_id) if campaign.approved_by_user_id else None,
            "actor_kind": "user",
            "source": "campaigns.approved_at",
        })
    if campaign.started_at:
        events.append({"type": "started", "at": campaign.started_at, "actor": None, "actor_kind": "system", "source": "campaigns.started_at"})
    if campaign.paused_at:
        events.append({"type": "paused", "at": campaign.paused_at, "actor": None, "actor_kind": "user", "source": "campaigns.paused_at"})
    if campaign.completed_at:
        end_type = {
            CampaignStatus.CANCELLED.value: "cancelled",
            CampaignStatus.FAILED.value: "failed",
            CampaignStatus.COMPLETED_WITH_ERRORS.value: "completed_with_errors",
        }.get(status_value, "completed")
        events.append({
            "type": end_type,
            "at": campaign.completed_at,
            "actor": None,
            "actor_kind": "user" if end_type == "cancelled" else "system",
            "description": campaign.cancelled_reason if end_type == "cancelled" else None,
            "source": "campaigns.completed_at",
        })
    elif campaign.cancelled_reason:
        events.append({
            "type": "cancelled",
            "at": None,
            "actor": None,
            "actor_kind": "user",
            "description": campaign.cancelled_reason,
            "source": "campaigns.cancelled_reason",
        })

    outbox_rows = (
        await db.execute(
            select(OutboxEvent.event_type, OutboxEvent.created_at, OutboxEvent.payload)
            .where(
                OutboxEvent.account_id == account_id,
                OutboxEvent.aggregate_type == "campaign",
                OutboxEvent.aggregate_id == str(campaign_id),
                OutboxEvent.event_type.in_(list(_OUTBOX_EVENT_LABELS)),
            )
            .order_by(OutboxEvent.created_at.asc())
            .limit(200)
        )
    ).all()
    has_outbox_archive = False
    for event_type, created_at, payload in outbox_rows:
        kind = _OUTBOX_EVENT_LABELS[event_type]
        has_outbox_archive = has_outbox_archive or kind == "archived"
        events.append({
            "type": kind,
            "at": created_at,
            "actor": None,
            "actor_kind": "user",
            "source": "outbox_events",
            "meta": payload if isinstance(payload, dict) else None,
        })
    if campaign.archived_at and not has_outbox_archive:
        events.append({"type": "archived", "at": campaign.archived_at, "actor": None, "actor_kind": "user", "source": "campaigns.archived_at"})

    children = (
        await db.execute(
            select(Campaign.id, Campaign.name, Campaign.created_at, Campaign.follow_up_type).where(
                Campaign.account_id == account_id, Campaign.parent_campaign_id == campaign_id
            )
        )
    ).all()
    for child in children:
        events.append({
            "type": "follow_up_created",
            "at": child.created_at,
            "actor": None,
            "actor_kind": "user",
            "source": "campaigns.parent_campaign_id",
            "meta": {"follow_up_campaign_id": str(child.id), "name": child.name, "follow_up_type": child.follow_up_type},
        })

    failed_rows = (
        await db.execute(
            select(CampaignRecipient.error_message, func.count(CampaignRecipient.id), func.max(CampaignRecipient.last_attempt_at))
            .where(CampaignRecipient.campaign_id == campaign_id, CampaignRecipient.status == CampaignRecipientStatus.FAILED.value)
            .group_by(CampaignRecipient.error_message)
            .order_by(func.count(CampaignRecipient.id).desc())
            .limit(50)
        )
    ).all()
    errors: dict[str, dict] = {}
    for error_message, count, last_at in failed_rows:
        reason = classify_campaign_failure(error_message)
        key = f"{reason.value}:{_error_code(error_message) or (error_message or '')[:80]}"
        entry = errors.setdefault(key, {
            "type": "message_error",
            "at": last_at,
            "actor": None,
            "actor_kind": "system",
            "reason_key": reason.value,
            "explanation": failure_reason_label(reason),
            "error_code": _error_code(error_message),
            "error_message": error_message,
            "count": 0,
            "source": "campaign_recipients.error_message",
        })
        entry["count"] += int(count)
        if last_at and (entry["at"] is None or last_at > entry["at"]):
            entry["at"] = last_at
    events.extend(errors.values())

    epoch = datetime(1970, 1, 1, tzinfo=UTC)
    events.sort(key=lambda e: e["at"] or epoch)
    return {"events": events, "is_complete_audit_log": False}


async def campaign_filter_options(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership | None,
) -> dict:
    """Creators and templates that appear on campaigns visible to this member."""
    scope = await _scope_clauses(db, account_id, membership)
    visible = select(Campaign.created_by_user_id, Campaign.template_id).where(*scope).subquery()
    creators = (
        await db.execute(
            select(User.id, User.full_name)
            .where(User.id.in_(select(visible.c.created_by_user_id)))
            .order_by(User.full_name.asc())
        )
    ).all()
    templates = (
        await db.execute(
            select(WhatsAppTemplate.id, WhatsAppTemplate.name, WhatsAppTemplate.language)
            .where(WhatsAppTemplate.account_id == account_id, WhatsAppTemplate.id.in_(select(visible.c.template_id)))
            .order_by(WhatsAppTemplate.name.asc())
        )
    ).all()
    return {
        "creators": [{"id": row.id, "name": row.full_name} for row in creators],
        "templates": [{"id": row.id, "name": row.name, "language": row.language} for row in templates],
    }


async def campaign_calendar_events(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership | None,
    filters: CampaignFilters,
    start: date,
    end: date,
) -> dict:
    """Campaigns placed on their actual start time, else their scheduled time.

    Drafts without a schedule are excluded (they have no sending date).
    """
    tz = await resolve_timezone(db, account_id, filters.tz)
    scope = await _scope_clauses(db, account_id, membership)
    start_utc, end_utc = _local_day_bounds(tz, start, end)
    placed_at = func.coalesce(Campaign.started_at, Campaign.scheduled_at)
    where = [
        *scope,
        *_filter_clauses(filters, tz, include_dates=False),
        placed_at.is_not(None),
        placed_at >= start_utc,
        placed_at < end_utc,
    ]
    metrics = _per_campaign_metrics_subquery(select(Campaign.id).where(*where))
    rows = (
        await db.execute(
            _list_select(metrics)
            .where(*where)
            .order_by(placed_at.asc())
            .limit(CALENDAR_EVENT_LIMIT)
        )
    ).all()
    events = []
    for row in rows:
        item = _serialize_list_row(row)
        placed = item["started_at"] or item["scheduled_at"]
        events.append({
            "id": item["id"],
            "name": item["name"],
            "status": item["status"],
            "at": placed,
            "basis": "started_at" if item["started_at"] else "scheduled_at",
            "channel": item["channel"],
            "template": item["template"],
            "metrics": item["metrics"],
        })
    return {"events": events, "timezone": str(tz), "truncated": len(rows) >= CALENDAR_EVENT_LIMIT}
