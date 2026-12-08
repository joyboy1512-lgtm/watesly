"""Read-only campaign analytics endpoints (reporting layer only)."""

from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies.auth import AuthContext, require_permissions
from app.core.permissions import Permission
from app.db.session import get_db
from app.services.campaign_reporting import (
    CampaignFilters,
    campaign_activity_log,
    campaign_calendar_events,
    campaign_details,
    campaign_filter_options,
    campaign_message_preview,
    campaign_performance_series,
    campaign_recipients_page,
    campaign_summary,
    export_campaigns,
    list_campaigns_page,
)

router = APIRouter()

_NOT_FOUND = {
    "CAMPAIGN_NOT_FOUND",
    "RECIPIENT_MESSAGE_NOT_FOUND",
    "ACCESS_FORBIDDEN",
    "INVALID_WHATSAPP_ACCOUNT",
    "ORGANIZATION_SUSPENDED",
    "CONVERSATION_FORBIDDEN",
}


def _raise(exc: ValueError) -> HTTPException:
    code = str(exc)
    if code in _NOT_FOUND:
        return HTTPException(status_code=404, detail="الحملة غير موجودة أو لا تملك صلاحية الوصول إليها.")
    return HTTPException(status_code=400, detail="تعذر تحميل البيانات.")


def campaign_filters(
    search: str | None = Query(None, max_length=160),
    status: list[str] | None = Query(None),
    whatsapp_account_id: list[UUID] | None = Query(None),
    template_id: list[UUID] | None = Query(None),
    created_by_user_id: UUID | None = Query(None),
    campaign_id: str | None = Query(None, max_length=40),
    error: str | None = Query(None, max_length=120),
    date_from: date | None = Query(None),
    date_to: date | None = Query(None),
    archive: Literal["active", "archived", "all"] = Query("active"),
    tz: str | None = Query(None, max_length=64),
) -> CampaignFilters:
    return CampaignFilters(
        search=search,
        statuses=status,
        whatsapp_account_ids=whatsapp_account_id,
        template_ids=template_id,
        created_by_user_id=created_by_user_id,
        campaign_id=campaign_id,
        error_text=error,
        date_from=date_from,
        date_to=date_to,
        archive=archive,
        tz=tz,
    )


@router.get("/summary")
async def summary(
    filters: CampaignFilters = Depends(campaign_filters),
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    return await campaign_summary(
        db, account_id=context.account_id, membership=context.membership, filters=filters
    )


@router.get("/filter-options")
async def filter_options(
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    return await campaign_filter_options(db, account_id=context.account_id, membership=context.membership)


@router.get("/performance")
async def performance(
    interval: Literal["day", "week", "month"] = Query("day"),
    filters: CampaignFilters = Depends(campaign_filters),
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    return await campaign_performance_series(
        db,
        account_id=context.account_id,
        membership=context.membership,
        filters=filters,
        interval=interval,
    )


@router.get("/campaigns")
async def campaigns(
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(25, ge=1, le=100),
    sort: str = Query("created_at", max_length=40),
    order: Literal["asc", "desc"] = Query("desc"),
    filters: CampaignFilters = Depends(campaign_filters),
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    return await list_campaigns_page(
        db,
        account_id=context.account_id,
        membership=context.membership,
        filters=filters,
        page=page,
        page_size=page_size,
        sort=sort,
        order=order,
    )


@router.get("/campaigns/export")
async def campaigns_export(
    format: Literal["csv", "xlsx"] = Query("csv"),
    sort: str = Query("created_at", max_length=40),
    order: Literal["asc", "desc"] = Query("desc"),
    ids: list[UUID] | None = Query(None),
    filters: CampaignFilters = Depends(campaign_filters),
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    content = await export_campaigns(
        db,
        account_id=context.account_id,
        membership=context.membership,
        filters=filters,
        sort=sort,
        order=order,
        ids=ids,
        fmt=format,
    )
    media_type = (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        if format == "xlsx"
        else "text/csv; charset=utf-8"
    )
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="campaigns.{format}"'},
    )


@router.get("/calendar")
async def calendar(
    start: date = Query(...),
    end: date = Query(...),
    filters: CampaignFilters = Depends(campaign_filters),
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    if end < start or (end - start).days > 62:
        raise HTTPException(status_code=400, detail="نطاق التقويم غير صالح.")
    return await campaign_calendar_events(
        db,
        account_id=context.account_id,
        membership=context.membership,
        filters=filters,
        start=start,
        end=end,
    )


@router.get("/campaigns/{campaign_id}")
async def details(
    campaign_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await campaign_details(
            db, account_id=context.account_id, campaign_id=campaign_id, membership=context.membership
        )
    except ValueError as exc:
        raise _raise(exc) from exc


@router.get("/campaigns/{campaign_id}/recipients")
async def recipients(
    campaign_id: UUID,
    status: str | None = Query(None, max_length=20),
    search: str | None = Query(None, max_length=120),
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(25, ge=1, le=100),
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await campaign_recipients_page(
            db,
            account_id=context.account_id,
            campaign_id=campaign_id,
            membership=context.membership,
            status=status,
            search=search,
            page=page,
            page_size=page_size,
        )
    except ValueError as exc:
        raise _raise(exc) from exc


@router.get("/campaigns/{campaign_id}/message-preview")
async def message_preview(
    campaign_id: UUID,
    recipient_id: UUID | None = Query(None),
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await campaign_message_preview(
            db,
            account_id=context.account_id,
            campaign_id=campaign_id,
            membership=context.membership,
            recipient_id=recipient_id,
        )
    except ValueError as exc:
        raise _raise(exc) from exc


@router.get("/campaigns/{campaign_id}/logs")
async def logs(
    campaign_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CAMPAIGNS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await campaign_activity_log(
            db, account_id=context.account_id, campaign_id=campaign_id, membership=context.membership
        )
    except ValueError as exc:
        raise _raise(exc) from exc
