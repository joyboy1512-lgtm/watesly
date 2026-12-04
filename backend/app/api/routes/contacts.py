from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Form, status
from fastapi.responses import PlainTextResponse, Response, JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies.auth import AuthContext, require_permissions
from app.core.permissions import Permission
from app.db.session import get_db
from app.schemas.contact import (
    ContactCreateRequest,
    ContactDuplicateGroup,
    ContactResponse,
    ContactStatsResponse,
)
from app.services.contact_management import (
    add_contact_tag,
    count_segment_contacts,
    delete_contact,
    export_contact_gdpr_json,
    export_contacts_csv,
    export_contacts_template_xlsx,
    export_contacts_xlsx,
    find_duplicate_phones,
    get_contact_activity,
    get_contact_or_raise,
    get_contacts_stats,
    get_custom_field_values,
    get_or_create_conversation_for_contact,
    import_contacts_file,
    list_contact_tags,
    remove_contact_tag,
    update_contact,
)
from app.services.interests import apply_contact_interests, list_contact_interests
from app.services.contacts import create_contact, list_contacts
from app.services.membership_access import (
    resolve_accessible_channel_ids,
    resolve_accessible_organization_ids,
)
from app.services.contact_campaign_groups import create_contact_group, load_last_campaigns_for_contacts
from app.services.contact_serialization import attach_last_campaigns, contact_to_response
from app.services.feature_flags import get_feature_flags

from pydantic import BaseModel, Field

router = APIRouter()

XLSX_MEDIA = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

LIFECYCLE_STAGES = ("lead", "prospect", "customer", "churned")


class ContactUpdateBody(BaseModel):
    display_name: str | None = None
    avatar_url: str | None = Field(default=None, max_length=1000)
    email: str | None = None
    language: str | None = None
    country_code: str | None = None
    region: str | None = Field(default=None, max_length=120)
    marketing_opt_in: bool | None = None
    lifecycle_stage: str | None = Field(default=None, max_length=30)


class ContactInterestsBody(BaseModel):
    interest_ids: list[UUID] = Field(default_factory=list)


class ContactGroupCreateBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    organization_id: UUID
    contact_ids: list[UUID] = Field(min_length=1, max_length=10000)
    color: str | None = Field(default=None, max_length=20)


def _contact_permissions(context: AuthContext) -> set[str]:
    from app.core.permissions import Permission, role_has_permission

    role = context.membership.role
    return {perm.value for perm in Permission if role_has_permission(role, perm)}


async def _serialize_contacts(context: AuthContext, db: AsyncSession, contacts: list) -> list[ContactResponse]:
    from app.services.contact_management import load_tags_for_contacts
    from app.services.interests import load_interests_for_contacts

    flags = await get_feature_flags(db, account_id=context.account_id)
    perms = _contact_permissions(context)
    mask = flags.get("privacy_mask_agents", True)
    contact_ids = [item.id for item in contacts]
    last_campaigns = await load_last_campaigns_for_contacts(
        db,
        account_id=context.account_id,
        contact_ids=contact_ids,
    )
    interests_by_contact = await load_interests_for_contacts(
        db,
        account_id=context.account_id,
        contact_ids=contact_ids,
    )
    tags_by_contact = await load_tags_for_contacts(
        db,
        account_id=context.account_id,
        contact_ids=contact_ids,
    )
    return attach_last_campaigns(
        contacts,
        role=context.membership.role,
        permissions=perms,
        privacy_mask_enabled=mask,
        last_campaigns=last_campaigns,
        interests_by_contact=interests_by_contact,
        tags_by_contact=tags_by_contact,
    )


async def _serialize_contact(context: AuthContext, db: AsyncSession, contact) -> ContactResponse:
    from app.services.contact_management import load_tags_for_contacts
    from app.services.interests import load_interests_for_contacts

    flags = await get_feature_flags(db, account_id=context.account_id)
    last_campaigns = await load_last_campaigns_for_contacts(
        db,
        account_id=context.account_id,
        contact_ids=[contact.id],
    )
    interests_by_contact = await load_interests_for_contacts(
        db,
        account_id=context.account_id,
        contact_ids=[contact.id],
    )
    tags_by_contact = await load_tags_for_contacts(
        db,
        account_id=context.account_id,
        contact_ids=[contact.id],
    )
    interest_rows = interests_by_contact.get(contact.id) or []
    tag_rows = tags_by_contact.get(contact.id) or []
    return contact_to_response(
        contact,
        role=context.membership.role,
        permissions=_contact_permissions(context),
        privacy_mask_enabled=flags.get("privacy_mask_agents", True),
        last_campaign=last_campaigns.get(contact.id),
        interest_ids=[item.id for item in interest_rows],
        interest_labels=[item.label for item in interest_rows],
        tag_ids=[item.id for item in tag_rows],
        tag_labels=[item.name for item in tag_rows],
    )


def _parse_uuid_csv(raw: str | None, *, label: str) -> list[UUID] | None:
    if not raw:
        return None
    try:
        values = [UUID(item.strip()) for item in raw.split(",") if item.strip()]
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid {label}") from exc
    return values or None


def _parse_str_csv(raw: str | None) -> list[str] | None:
    if not raw:
        return None
    values = [item.strip() for item in raw.split(",") if item.strip()]
    return values or None


@router.get("", response_model=list[ContactResponse])
async def get_contacts(
    limit: int = Query(100, ge=1, le=5000),
    q: str | None = None,
    channel_id: UUID | None = None,
    channel_ids: str | None = Query(None, description="Comma-separated channel IDs (OR match)"),
    organization_id: UUID | None = None,
    organization_ids: str | None = Query(None, description="Comma-separated organization IDs (OR match)"),
    tag_id: UUID | None = None,
    tag_ids: str | None = Query(None, description="Comma-separated tag IDs (OR match)"),
    interest_id: UUID | None = None,
    interest_ids: str | None = Query(None, description="Comma-separated interest IDs (OR match)"),
    segment_id: UUID | None = None,
    lifecycle_stage: str | None = None,
    lifecycle_stages: str | None = Query(None, description="Comma-separated lifecycle stages (OR match)"),
    region: str | None = Query(None, max_length=120, description="Exact contact region/area filter"),
    regions: str | None = Query(None, description="Comma-separated regions (OR match)"),
    ids: str | None = Query(None, description="Comma-separated contact IDs (e.g. Excel audience lock)"),
    whatsapp_status: str | None = Query(
        default=None,
        pattern=r"^(accepts|reachable|unreachable|invalid|dnd)$",
    ),
    whatsapp_statuses: str | None = Query(
        None,
        description="Comma-separated WhatsApp statuses (OR match)",
    ),
    last_campaign_ids: str | None = Query(None, description="Comma-separated last campaign IDs (OR match)"),
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    accessible_channels = await resolve_accessible_channel_ids(
        db, account_id=context.account_id, membership=context.membership
    )
    accessible_orgs = await resolve_accessible_organization_ids(
        db, account_id=context.account_id, membership=context.membership
    )
    parsed_channel_ids = _parse_uuid_csv(channel_ids, label="channel IDs")
    parsed_org_ids = _parse_uuid_csv(organization_ids, label="organization IDs")
    if channel_id is not None and accessible_channels is not None and channel_id not in accessible_channels:
        return []
    if organization_id is not None and accessible_orgs is not None and organization_id not in accessible_orgs:
        return []
    if parsed_channel_ids and accessible_channels is not None:
        parsed_channel_ids = [item for item in parsed_channel_ids if item in accessible_channels]
        if not parsed_channel_ids:
            return []
    if parsed_org_ids and accessible_orgs is not None:
        parsed_org_ids = [item for item in parsed_org_ids if item in accessible_orgs]
        if not parsed_org_ids:
            return []
    contact_ids = _parse_uuid_csv(ids, label="contact IDs")
    if ids is not None and contact_ids is None:
        return []
    contacts = await list_contacts(
        db,
        context.account_id,
        limit=limit,
        channel_id=channel_id,
        channel_ids=parsed_channel_ids,
        organization_id=organization_id,
        organization_ids=parsed_org_ids,
        tag_id=tag_id,
        tag_ids=_parse_uuid_csv(tag_ids, label="tag IDs"),
        interest_id=interest_id,
        interest_ids=_parse_uuid_csv(interest_ids, label="interest IDs"),
        segment_id=segment_id,
        lifecycle_stage=lifecycle_stage,
        lifecycle_stages=_parse_str_csv(lifecycle_stages),
        region=region,
        regions=_parse_str_csv(regions),
        whatsapp_status=whatsapp_status,
        whatsapp_statuses=_parse_str_csv(whatsapp_statuses),
        last_campaign_ids=_parse_uuid_csv(last_campaign_ids, label="last campaign IDs"),
        contact_ids=contact_ids,
        q=q,
        accessible_channel_ids=accessible_channels if channel_id is None and not parsed_channel_ids else None,
        accessible_organization_ids=accessible_orgs if organization_id is None and not parsed_org_ids else None,
    )
    return await _serialize_contacts(context, db, contacts)


@router.get("/stats", response_model=ContactStatsResponse)
async def get_contacts_stats_route(
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    return await get_contacts_stats(db, context.account_id)


@router.get("/duplicates", response_model=list[ContactDuplicateGroup])
async def get_contacts_duplicates(
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    return await find_duplicate_phones(db, context.account_id)


class ContactMergeRequest(BaseModel):
    primary_contact_id: UUID
    secondary_contact_id: UUID


@router.get("/regions")
async def get_contact_regions(
    organization_id: UUID | None = None,
    channel_id: UUID | None = None,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    from app.services.contacts import list_contact_regions

    accessible_channels = await resolve_accessible_channel_ids(
        db, account_id=context.account_id, membership=context.membership
    )
    accessible_orgs = await resolve_accessible_organization_ids(
        db, account_id=context.account_id, membership=context.membership
    )
    if channel_id is not None and accessible_channels is not None and channel_id not in accessible_channels:
        return []
    if organization_id is not None and accessible_orgs is not None and organization_id not in accessible_orgs:
        return []
    return await list_contact_regions(
        db,
        context.account_id,
        organization_id=organization_id,
        channel_id=channel_id,
        accessible_channel_ids=accessible_channels if channel_id is None else None,
        accessible_organization_ids=accessible_orgs if organization_id is None else None,
    )


@router.post("", response_model=ContactResponse, status_code=status.HTTP_201_CREATED)
async def post_contact(
    payload: ContactCreateRequest,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await create_contact(db, account_id=context.account_id, payload=payload)
    except ValueError as exc:
        messages = {
            "INVALID_CHANNEL": (400, "Channel is invalid"),
            "CHANNEL_ORGANIZATION_MISMATCH": (400, "Channel does not belong to this organization"),
            "INVALID_TAG": (400, "One or more tags are invalid"),
            "INVALID_INTEREST": (400, "One or more interests are invalid"),
        }
        code, detail = messages.get(str(exc), (400, "Unable to create contact"))
        raise HTTPException(status_code=code, detail=detail) from exc


@router.get("/export")
async def export_contacts(
    format: str = Query("xlsx", pattern=r"^(xlsx|csv)$"),
    ids: str | None = Query(None, description="Comma-separated contact IDs for partial export"),
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    contact_ids: list[UUID] | None = None
    if ids:
        try:
            contact_ids = [UUID(item.strip()) for item in ids.split(",") if item.strip()]
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid contact IDs") from exc
        if not contact_ids:
            raise HTTPException(status_code=400, detail="No valid contact IDs provided")

    filename = "contacts-selected" if contact_ids else "contacts"
    try:
        if format == "csv":
            csv_data = await export_contacts_csv(db, context.account_id, contact_ids=contact_ids)
            return PlainTextResponse(
                csv_data,
                media_type="text/csv",
                headers={"Content-Disposition": f"attachment; filename={filename}.csv"},
            )
        content = await export_contacts_xlsx(db, context.account_id, contact_ids=contact_ids)
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail="Spreadsheet export is unavailable. Rebuild the API image after dependency updates.",
        ) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Unable to export contacts") from exc
    return Response(
        content=content,
        media_type=XLSX_MEDIA,
        headers={"Content-Disposition": f"attachment; filename={filename}.xlsx"},
    )


@router.get("/export-template")
async def export_contacts_template(
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
):
    try:
        content = await export_contacts_template_xlsx()
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="Spreadsheet export is unavailable.") from exc
    return Response(
        content=content,
        media_type=XLSX_MEDIA,
        headers={"Content-Disposition": "attachment; filename=contacts-import-template.xlsx"},
    )


@router.post("/import")
async def import_contacts(
    organization_id: UUID = Form(...),
    channel_id: UUID = Form(...),
    file: UploadFile = File(...),
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    content = await file.read()
    filename = file.filename or "contacts.csv"
    try:
        return await import_contacts_file(
            db,
            account_id=context.account_id,
            organization_id=organization_id,
            channel_id=channel_id,
            content=content,
            filename=filename,
        )
    except ValueError as exc:
        code = str(exc)
        messages = {
            "UNSUPPORTED_FILE_FORMAT": "صيغة الملف غير مدعومة. استخدم .xlsx أو .csv",
            "FILE_TOO_LARGE": "حجم الملف كبير جداً (الحد الأقصى 10 MB)",
            "INVALID_CHANNEL": "القناة غير صالحة.",
            "CHANNEL_ORGANIZATION_MISMATCH": "القناة لا تتبع الفرع المختار.",
        }
        raise HTTPException(status_code=400, detail=messages.get(code, code)) from exc


@router.post("/groups")
async def post_contact_group(
    payload: ContactGroupCreateBody,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    accessible_orgs = await resolve_accessible_organization_ids(
        db, account_id=context.account_id, membership=context.membership
    )
    if accessible_orgs is not None and payload.organization_id not in accessible_orgs:
        raise HTTPException(status_code=403, detail="Organization is not accessible")
    try:
        return await create_contact_group(
            db,
            account_id=context.account_id,
            organization_id=payload.organization_id,
            name=payload.name,
            contact_ids=payload.contact_ids,
            color=payload.color,
        )
    except ValueError as exc:
        messages = {
            "NO_CONTACTS": (400, "اختر عميلاً واحداً على الأقل"),
            "INVALID_NAME": (400, "اسم المجموعة غير صالح"),
        }
        code, detail = messages.get(str(exc), (400, "تعذر إنشاء المجموعة"))
        raise HTTPException(status_code=code, detail=detail) from exc


@router.post("/merge")
async def post_merge_contacts(
    payload: ContactMergeRequest,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    from app.services.contact_merge import merge_contacts

    try:
        return await merge_contacts(
            db,
            account_id=context.account_id,
            primary_contact_id=payload.primary_contact_id,
            secondary_contact_id=payload.secondary_contact_id,
        )
    except ValueError as exc:
        detail = str(exc)
        code = 404 if detail == "CONTACT_NOT_FOUND" else 400
        raise HTTPException(status_code=code, detail=detail) from exc


@router.get("/{contact_id}/merge-suggestions")
async def get_contact_merge_suggestions(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    from app.services.contact_merge import suggest_contact_merges_for_contact

    try:
        return await suggest_contact_merges_for_contact(
            db, account_id=context.account_id, contact_id=contact_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="Contact not found") from exc


@router.get("/{contact_id}", response_model=ContactResponse)
async def get_contact(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        contact = await get_contact_or_raise(db, account_id=context.account_id, contact_id=contact_id)
        return await _serialize_contact(context, db, contact)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.patch("/{contact_id}", response_model=ContactResponse)
async def patch_contact(
    contact_id: UUID,
    payload: ContactUpdateBody,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        contact = await update_contact(
            db,
            account_id=context.account_id,
            contact_id=contact_id,
            display_name=payload.display_name,
            avatar_url=payload.avatar_url,
            email=payload.email,
            language=payload.language,
            country_code=payload.country_code,
            region=payload.region,
            marketing_opt_in=payload.marketing_opt_in,
            lifecycle_stage=payload.lifecycle_stage,
        )
        return await _serialize_contact(context, db, contact)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/{contact_id}", status_code=204)
async def remove_contact(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        await delete_contact(db, account_id=context.account_id, contact_id=contact_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{contact_id}/activity")
async def get_contact_activity_route(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await get_contact_activity(db, account_id=context.account_id, contact_id=contact_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{contact_id}/export-data")
async def export_contact_data(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        data = await export_contact_gdpr_json(db, account_id=context.account_id, contact_id=contact_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": f"attachment; filename=contact-{contact_id}.json"},
    )


@router.post("/{contact_id}/conversation")
async def post_contact_conversation(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONVERSATIONS_VIEW, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        conversation, created = await get_or_create_conversation_for_contact(
            db, account_id=context.account_id, contact_id=contact_id, reactivate=True
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"conversation_id": str(conversation.id), "created": created}


@router.get("/{contact_id}/tags")
async def get_contact_tags(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await list_contact_tags(db, context.account_id, contact_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/{contact_id}/tags/{tag_id}", status_code=204)
async def post_contact_tag(
    contact_id: UUID,
    tag_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        await add_contact_tag(db, account_id=context.account_id, contact_id=contact_id, tag_id=tag_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/{contact_id}/tags/{tag_id}", status_code=204)
async def delete_contact_tag(
    contact_id: UUID,
    tag_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        await remove_contact_tag(db, account_id=context.account_id, contact_id=contact_id, tag_id=tag_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{contact_id}/interests")
async def get_contact_interests(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    try:
        items = await list_contact_interests(db, context.account_id, contact_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return [
        {
            "id": str(item.id),
            "slug": item.slug,
            "label": item.label,
            "exclude_genders": list(item.exclude_genders or []),
        }
        for item in items
    ]


@router.put("/{contact_id}/interests")
async def put_contact_interests(
    contact_id: UUID,
    payload: ContactInterestsBody,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_EDIT, write=True)),
    db: AsyncSession = Depends(get_db),
):
    try:
        await apply_contact_interests(
            db,
            account_id=context.account_id,
            contact_id=contact_id,
            interest_ids=payload.interest_ids,
        )
        await db.commit()
        items = await list_contact_interests(db, context.account_id, contact_id)
    except ValueError as exc:
        if str(exc) == "INVALID_INTEREST":
            raise HTTPException(status_code=400, detail="One or more interests are invalid") from exc
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return [
        {
            "id": str(item.id),
            "slug": item.slug,
            "label": item.label,
            "exclude_genders": list(item.exclude_genders or []),
        }
        for item in items
    ]


@router.get("/{contact_id}/custom-fields")
async def get_contact_custom_fields(
    contact_id: UUID,
    context: AuthContext = Depends(require_permissions(Permission.CONTACTS_VIEW)),
    db: AsyncSession = Depends(get_db),
):
    return await get_custom_field_values(db, contact_id)
