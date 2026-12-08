from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import desc, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models.contact import Contact
from app.models.conversation import Conversation, ConversationStatus
from app.models.conversation_event import ConversationEvent
from app.models.conversation_note import ConversationNote
from app.models.conversation_read_state import ConversationReadState
from app.models.membership import Membership, MembershipRole
from app.models.message import Message, MessageDirection
from app.services.notifications import create_notification
from app.services.whatsapp_window import compute_service_window
from app.services.membership_access import (
    ensure_membership_channel_access,
    resolve_accessible_channel_ids,
)
from app.schemas.conversation import ConversationUpdateRequest, ConversationResponse

_LIST_LIMIT_MAX = 5000


async def _accessible_channel_ids(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership,
) -> list[UUID] | None:
    return await resolve_accessible_channel_ids(
        db, account_id=account_id, membership=membership
    )


async def ensure_conversation_channel_access(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership,
    channel_id: UUID,
) -> None:
    await ensure_membership_channel_access(
        db,
        account_id=account_id,
        membership=membership,
        channel_id=channel_id,
    )


def _limited_to_assigned_conversations(membership: Membership) -> bool:
    """Viewers only see assigned threads; agents see all accessible channel conversations."""
    return membership.role == MembershipRole.VIEWER


def build_conversation_response(
    *,
    conversation: Conversation,
    contact: Contact,
    message: Message | None,
    unread: int,
    last_inbound_at: datetime | None,
    channel_type: str | None = None,
) -> ConversationResponse:
    window = compute_service_window(last_inbound_at)
    now = datetime.now(UTC)
    last_message_direction = None
    needs_reply = False
    waiting_minutes = None
    if message is not None:
        last_message_direction = (
            message.direction.value
            if hasattr(message.direction, "value")
            else str(message.direction)
        )
        if (
            last_message_direction == MessageDirection.INBOUND
            and conversation.status in {ConversationStatus.OPEN, ConversationStatus.PENDING}
            and conversation.archived_at is None
        ):
            needs_reply = True
            if conversation.last_message_at:
                waiting_minutes = max(
                    0,
                    int((now - conversation.last_message_at).total_seconds() // 60),
                )
    return ConversationResponse(
        id=conversation.id,
        organization_id=conversation.organization_id,
        channel_id=conversation.channel_id,
        channel_type=channel_type,
        contact_id=conversation.contact_id,
        assigned_membership_id=conversation.assigned_membership_id,
        collaborator_membership_ids=[
            UUID(str(item))
            for item in (getattr(conversation, "collaborator_membership_ids", None) or [])
            if str(item).strip()
        ],
        status=conversation.status,
        priority=conversation.priority,
        last_message_at=conversation.last_message_at,
        first_response_at=conversation.first_response_at,
        closed_at=conversation.closed_at,
        is_starred=conversation.is_starred,
        snoozed_until=conversation.snoozed_until,
        archived_at=conversation.archived_at,
        unread_count=unread,
        contact_name=contact.display_name,
        contact_address=contact.external_address,
        last_message_text=message.text_body if message else None,
        last_message_status=message.status if message else None,
        last_inbound_at=window["last_inbound_at"],
        service_window_open=window["service_window_open"],
        service_window_expires_at=window["service_window_expires_at"],
        requires_template=window["requires_template"],
        last_message_direction=last_message_direction,
        needs_reply=needs_reply,
        waiting_minutes=waiting_minutes,
        sla_deadline_at=conversation.sla_deadline_at,
        sla_breached_at=conversation.sla_breached_at,
    )


async def list_conversations(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership,
    limit: int = 100,
    include_archived: bool = False,
    archived_only: bool = False,
    starred_only: bool = False,
    snoozed_only: bool = False,
    engaged_only: bool = False,
    channel_id: UUID | None = None,
    organization_id: UUID | None = None,
    inbox_scope: str | None = None,
    custom_inbox_id: UUID | None = None,
    needs_reply: bool | None = None,
    open_only: bool = False,
) -> list[tuple[Conversation, Contact, Message | None, int]]:
    latest_message_id = (
        select(Message.id)
        .where(Message.conversation_id == Conversation.id)
        .order_by(Message.created_at.desc())
        .limit(1)
        .correlate(Conversation)
        .scalar_subquery()
    )
    # The stored read-state counter is never incremented on inbound, so count
    # inbound messages since this member last read (or since our last reply).
    outbound_message = aliased(Message)
    last_outbound_at = (
        select(func.max(outbound_message.created_at))
        .where(
            outbound_message.conversation_id == Conversation.id,
            outbound_message.direction == MessageDirection.OUTBOUND,
        )
        .correlate(Conversation)
        .scalar_subquery()
    )
    unread_message = aliased(Message)
    unread_since = func.coalesce(
        ConversationReadState.last_read_at,
        last_outbound_at,
        datetime(1970, 1, 1, tzinfo=UTC),
    )
    computed_unread = (
        select(func.count(unread_message.id))
        .where(
            unread_message.conversation_id == Conversation.id,
            unread_message.direction == MessageDirection.INBOUND,
            unread_message.created_at > unread_since,
        )
        .correlate(Conversation, ConversationReadState)
        .scalar_subquery()
    )
    now = datetime.now(UTC)
    query = (
        select(Conversation, Contact, Message, computed_unread)
        .join(Contact, Contact.id == Conversation.contact_id)
        .outerjoin(Message, Message.id == latest_message_id)
        .outerjoin(
            ConversationReadState,
            (ConversationReadState.conversation_id == Conversation.id)
            & (ConversationReadState.membership_id == membership.id),
        )
        .where(
            Conversation.account_id == account_id,
            Conversation.deleted_at.is_(None),
            Contact.deleted_at.is_(None),
        )
        .limit(min(max(limit, 1), _LIST_LIMIT_MAX))
    )
    if engaged_only:
        # Use an alias: Message is already outer-joined as the latest row, so a
        # bare EXISTS on Message auto-correlates away its FROM and fails at compile.
        inbound_message = aliased(Message)
        inbound_exists = exists(
            select(inbound_message.id).where(
                inbound_message.conversation_id == Conversation.id,
                inbound_message.direction == MessageDirection.INBOUND,
            )
        )
        query = query.where(inbound_exists)
    if archived_only:
        query = query.where(Conversation.archived_at.is_not(None))
    elif not include_archived:
        query = query.where(Conversation.archived_at.is_(None))
    if snoozed_only:
        query = query.where(
            Conversation.snoozed_until.is_not(None),
            Conversation.snoozed_until > now,
        )
    else:
        query = query.where(
            (Conversation.snoozed_until.is_(None)) | (Conversation.snoozed_until <= now)
        )
    if starred_only:
        query = query.where(Conversation.is_starred.is_(True))
    accessible = await _accessible_channel_ids(db, account_id=account_id, membership=membership)
    if accessible is not None:
        query = query.where(Conversation.channel_id.in_(accessible))
    if channel_id is not None:
        if accessible is not None and channel_id not in accessible:
            return []
        query = query.where(Conversation.channel_id == channel_id)
    if organization_id is not None:
        query = query.where(Conversation.organization_id == organization_id)
    scope = (inbox_scope or "").strip().lower()
    if scope == "mine":
        query = query.where(Conversation.assigned_membership_id == membership.id)
    elif scope == "collaborations":
        query = query.where(
            Conversation.collaborator_membership_ids.contains([str(membership.id)]),
            Conversation.assigned_membership_id.is_distinct_from(membership.id),
        )
    elif scope == "team":
        from app.services.conversation_timeline import team_membership_ids

        member_ids = await team_membership_ids(db, account_id=account_id, membership=membership)
        query = query.where(Conversation.assigned_membership_id.in_(list(member_ids)))
    elif scope == "unassigned":
        query = query.where(Conversation.assigned_membership_id.is_(None))
    elif scope == "blocked":
        query = query.where(Conversation.status == ConversationStatus.SPAM)
    if scope != "blocked":
        # Keep spam out of normal inbox scopes; use blocked tab to review them.
        query = query.where(Conversation.status != ConversationStatus.SPAM)
    if open_only:
        query = query.where(
            Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING])
        )
    if custom_inbox_id is not None:
        from app.models.channel import Channel
        from app.models.conversation_tag import ConversationTag
        from app.models.custom_inbox import CustomInbox

        custom = await db.get(CustomInbox, custom_inbox_id)
        if custom is None or custom.account_id != account_id:
            return []
        filters = custom.filters_json or {}
        if filters.get("assigned_membership_id"):
            query = query.where(Conversation.assigned_membership_id == UUID(str(filters["assigned_membership_id"])))
        if filters.get("priority"):
            query = query.where(Conversation.priority == filters["priority"])
        if filters.get("status"):
            query = query.where(Conversation.status == filters["status"])
        if filters.get("starred") is True:
            query = query.where(Conversation.is_starred.is_(True))
        if filters.get("channel_type"):
            query = query.join(Channel, Channel.id == Conversation.channel_id).where(
                Channel.type == filters["channel_type"]
            )
        tag_ids = filters.get("tag_ids") or []
        if tag_ids:
            tag_uuids = [UUID(str(tag_id)) for tag_id in tag_ids]
            query = query.where(
                Conversation.id.in_(
                    select(ConversationTag.conversation_id).where(ConversationTag.tag_id.in_(tag_uuids))
                )
            )
        if filters.get("needs_reply") is True:
            query = query.where(
                Message.direction == MessageDirection.INBOUND,
                Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]),
            )
    if needs_reply is True:
        # Same definition as dashboard/inbox «تنتظر الرد».
        from app.services.conversation_attention import waiting_reply_predicates

        query = query.where(*waiting_reply_predicates(now=now))
    if _limited_to_assigned_conversations(membership) and scope not in {"mine", "team", "collaborations"}:
        query = query.where(
            (Conversation.assigned_membership_id == membership.id)
            | Conversation.collaborator_membership_ids.contains([str(membership.id)])
        )
    # Waiting queue and default inbox: newest activity first (WhatsApp-style).
    query = query.order_by(desc(Conversation.last_message_at).nulls_last())
    rows = list((await db.execute(query)).all())
    result = []
    for conversation, contact, message, unread in rows:
        result.append((conversation, contact, message, int(unread or 0)))
    return result


async def list_messages(
    db: AsyncSession,
    *,
    account_id: UUID,
    conversation_id: UUID,
    membership: Membership,
) -> list[Message]:
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None or conversation.account_id != account_id or conversation.deleted_at is not None:
        raise ValueError("CONVERSATION_NOT_FOUND")
    if _limited_to_assigned_conversations(membership):
        collab_ids = {
            str(item)
            for item in (getattr(conversation, "collaborator_membership_ids", None) or [])
            if str(item).strip()
        }
        if (
            conversation.assigned_membership_id != membership.id
            and str(membership.id) not in collab_ids
        ):
            raise ValueError("CONVERSATION_FORBIDDEN")
    await ensure_conversation_channel_access(
        db,
        account_id=account_id,
        membership=membership,
        channel_id=conversation.channel_id,
    )

    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
    )
    return list(result.scalars().all())


async def _membership_display_name(db: AsyncSession, membership_id: UUID | None) -> str:
    if membership_id is None:
        return "غير معيّن"
    from app.models.user import User

    membership = await db.get(Membership, membership_id)
    if membership is None:
        return "موظف"
    user = await db.get(User, membership.user_id)
    return (user.full_name if user and user.full_name else None) or "موظف"


async def _write_manual_handoff_note(
    db: AsyncSession,
    *,
    conversation: Conversation,
    actor_user_id: UUID,
    previous_membership_id: UUID | None,
    next_membership: Membership,
) -> None:
    """Internal note when a human reassigns the conversation (Wave 5)."""
    from app.models.user import User

    actor = await db.get(User, actor_user_id)
    actor_name = (actor.full_name if actor and actor.full_name else None) or "موظف"
    previous_name = await _membership_display_name(db, previous_membership_id)
    next_user = await db.get(User, next_membership.user_id)
    next_name = (next_user.full_name if next_user and next_user.full_name else None) or "موظف"
    body = (
        "[تسليم بين الموظفين]\n"
        f"حوّل: {actor_name}\n"
        f"من: {previous_name}\n"
        f"إلى: {next_name}\n"
        "يرجى مراجعة آخر رسائل العميل قبل الرد."
    )
    db.add(
        ConversationNote(
            conversation_id=conversation.id,
            user_id=actor_user_id,
            body=body[:4000],
            mentions=None,
            is_internal=True,
            kind="note",
        )
    )


async def update_conversation(
    db: AsyncSession,
    *,
    account_id: UUID,
    conversation_id: UUID,
    actor_user_id: UUID,
    payload: ConversationUpdateRequest,
) -> Conversation:
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None or conversation.account_id != account_id or conversation.deleted_at is not None:
        raise ValueError("CONVERSATION_NOT_FOUND")

    changes = {}
    automation_run_ids: list = []
    if payload.assigned_membership_id is not None:
        membership = await db.get(Membership, payload.assigned_membership_id)
        if membership is None or membership.account_id != account_id:
            raise ValueError("INVALID_ASSIGNEE")
        previous_assignee_id = conversation.assigned_membership_id
        assignee_changed = previous_assignee_id != payload.assigned_membership_id
        changes["assigned_membership_id"] = str(payload.assigned_membership_id)
        conversation.assigned_membership_id = payload.assigned_membership_id

        await create_notification(
            db,
            account_id=account_id,
            user_id=membership.user_id,
            type="conversation_assigned",
            title="تم تعيين محادثة لك",
            body="تم تحويل محادثة جديدة إلى حسابك.",
            data={"conversation_id": str(conversation.id)},
        )
        from app.models.automation import AutomationTriggerType
        from app.services.automation_triggers import (
            build_conversation_trigger_payload,
            queue_automation_runs,
        )

        trigger_payload = await build_conversation_trigger_payload(
            db,
            conversation,
            assigned_membership_id=str(payload.assigned_membership_id),
        )
        automation_run_ids = await queue_automation_runs(
            db,
            account_id=account_id,
            trigger_type=AutomationTriggerType.CONVERSATION_ASSIGNED,
            trigger_payload=trigger_payload,
        )
        if assignee_changed:
            await _write_manual_handoff_note(
                db,
                conversation=conversation,
                actor_user_id=actor_user_id,
                previous_membership_id=previous_assignee_id,
                next_membership=membership,
            )

    if payload.status is not None:
        changes["status"] = payload.status.value
        conversation.status = payload.status
        if payload.status == ConversationStatus.CLOSED:
            conversation.closed_at = datetime.now(UTC)
        elif conversation.closed_at is not None:
            conversation.closed_at = None

    if payload.priority is not None:
        changes["priority"] = payload.priority.value
        conversation.priority = payload.priority

    if payload.is_starred is not None:
        changes["is_starred"] = payload.is_starred
        conversation.is_starred = payload.is_starred

    if "snoozed_until" in payload.model_fields_set:
        changes["snoozed_until"] = payload.snoozed_until.isoformat() if payload.snoozed_until else None
        conversation.snoozed_until = payload.snoozed_until

    if payload.archived is not None:
        conversation.archived_at = datetime.now(UTC) if payload.archived else None
        changes["archived"] = payload.archived

    if "collaborator_membership_ids" in payload.model_fields_set:
        raw_ids = payload.collaborator_membership_ids or []
        cleaned: list[str] = []
        seen: set[str] = set()
        previous = {
            str(item)
            for item in (getattr(conversation, "collaborator_membership_ids", None) or [])
            if str(item).strip()
        }
        for item in raw_ids[:20]:
            mid = str(item)
            if mid in seen:
                continue
            member = await db.get(Membership, item)
            if member is None or member.account_id != account_id:
                raise ValueError("INVALID_COLLABORATOR")
            seen.add(mid)
            cleaned.append(mid)
            if mid not in previous:
                await create_notification(
                    db,
                    account_id=account_id,
                    user_id=member.user_id,
                    type="conversation_collaborator",
                    title="أُضفتَ مساعداً على محادثة",
                    body="يمكنك متابعة المحادثة والمساعدة دون أن تكون المسؤول المعيّن.",
                    data={"conversation_id": str(conversation.id)},
                )
        conversation.collaborator_membership_ids = cleaned
        changes["collaborator_membership_ids"] = cleaned

    closing_note = payload.closing_note
    closing_reason = payload.closing_reason
    if closing_note:
        changes["closing_note"] = closing_note
    if closing_reason:
        changes["closing_reason"] = closing_reason

    db.add(
        ConversationEvent(
            conversation_id=conversation.id,
            actor_user_id=actor_user_id,
            event_type="conversation_updated",
            data=changes,
        )
    )

    if (
        payload.archived is True
        and closing_note
    ):
        note_body = closing_note
        if closing_reason:
            note_body = f"[{closing_reason}] {closing_note}"
        db.add(
            ConversationNote(
                conversation_id=conversation.id,
                user_id=actor_user_id,
                body=note_body,
                mentions=None,
                is_internal=True,
            )
        )
        db.add(
            ConversationEvent(
                conversation_id=conversation.id,
                actor_user_id=actor_user_id,
                event_type="conversation.closed_with_note",
                data={
                    "closing_note": closing_note,
                    "closing_reason": closing_reason,
                },
            )
        )

    if (
        "snoozed_until" in payload.model_fields_set
        and payload.snoozed_until is not None
    ):
        db.add(
            ConversationEvent(
                conversation_id=conversation.id,
                actor_user_id=actor_user_id,
                event_type="conversation.snoozed",
                data={"until": payload.snoozed_until.isoformat()},
            )
        )

    if payload.archived is True:
        from app.models.automation import AutomationTriggerType
        from app.services.automation_triggers import (
            build_conversation_trigger_payload,
            queue_automation_runs,
        )

        closed_payload = await build_conversation_trigger_payload(
            db,
            conversation,
            closing_reason=closing_reason,
            source="user",
        )
        closed_runs = await queue_automation_runs(
            db,
            account_id=account_id,
            trigger_type=AutomationTriggerType.CONVERSATION_CLOSED,
            trigger_payload=closed_payload,
        )
        automation_run_ids = list(automation_run_ids) + list(closed_runs)

    await db.commit()
    await db.refresh(conversation)
    if automation_run_ids:
        from app.services.automation_triggers import dispatch_automation_runs

        dispatch_automation_runs(automation_run_ids)
    return conversation


async def get_conversation_for_send(
    db: AsyncSession,
    *,
    account_id: UUID,
    conversation_id: UUID,
    membership: Membership,
) -> Conversation:
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None or conversation.account_id != account_id or conversation.deleted_at is not None:
        raise ValueError("CONVERSATION_NOT_FOUND")
    if _limited_to_assigned_conversations(membership):
        collab_ids = {
            str(item)
            for item in (getattr(conversation, "collaborator_membership_ids", None) or [])
            if str(item).strip()
        }
        if (
            conversation.assigned_membership_id != membership.id
            and str(membership.id) not in collab_ids
        ):
            raise ValueError("CONVERSATION_FORBIDDEN")
    await ensure_conversation_channel_access(
        db,
        account_id=account_id,
        membership=membership,
        channel_id=conversation.channel_id,
    )
    return conversation
