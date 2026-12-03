from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assignment_rule import AssignmentRule, AssignmentStrategy
from app.models.conversation import Conversation, ConversationStatus
from app.models.membership import Membership, MembershipStatus
from app.models.organization import Organization
from app.models.team import Team
from app.models.team_member import TeamMember
from app.models.organization_membership import OrganizationMembership
from app.schemas.assignment import (
    AssignmentRuleCreateRequest,
    AssignmentRuleUpdateRequest,
    TeamCreateRequest,
    TeamUpdateMembersRequest,
    TeamUpdateRequest,
)
from app.services.shift_hours import (
    has_configured_shift,
    is_within_shift,
    normalize_shift_hours,
)


async def _validate_memberships(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership_ids: list[UUID],
) -> set[UUID]:
    if not membership_ids:
        return set()
    result = await db.execute(
        select(Membership.id).where(
            Membership.account_id == account_id,
            Membership.status == MembershipStatus.ACTIVE,
            Membership.id.in_(membership_ids),
        )
    )
    valid = set(result.scalars().all())
    if valid != set(membership_ids):
        raise ValueError("INVALID_MEMBERSHIP")
    return valid


async def _validate_memberships_in_organization(
    db: AsyncSession,
    *,
    account_id: UUID,
    organization_id: UUID,
    membership_ids: list[UUID],
) -> set[UUID]:
    valid = await _validate_memberships(
        db,
        account_id=account_id,
        membership_ids=membership_ids,
    )
    if not valid:
        return valid
    result = await db.execute(
        select(OrganizationMembership.membership_id).where(
            OrganizationMembership.membership_id.in_(valid),
            OrganizationMembership.organization_id == organization_id,
        )
    )
    in_org = set(result.scalars().all())
    if in_org != valid:
        raise ValueError("MEMBER_OUT_OF_BRANCH")
    return valid


def _team_member_shift_map(members: list[TeamMember]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in members:
        if isinstance(row.shift_hours_json, dict) and row.shift_hours_json:
            out[str(row.membership_id)] = normalize_shift_hours(row.shift_hours_json)
    return out


async def _load_team_members(db: AsyncSession, team_id: UUID) -> list[TeamMember]:
    result = await db.execute(select(TeamMember).where(TeamMember.team_id == team_id))
    return list(result.scalars().all())


async def create_team(
    db: AsyncSession,
    *,
    account_id: UUID,
    payload: TeamCreateRequest,
) -> tuple[Team, list[UUID], dict[str, dict]]:
    organization = await db.get(Organization, payload.organization_id)
    if organization is None or organization.account_id != account_id:
        raise ValueError("INVALID_ORGANIZATION")

    valid_memberships = await _validate_memberships_in_organization(
        db,
        account_id=account_id,
        organization_id=payload.organization_id,
        membership_ids=payload.membership_ids,
    )

    shift_hours = (
        normalize_shift_hours(payload.shift_hours_json)
        if payload.shift_hours_json is not None
        else {}
    )
    team = Team(
        account_id=account_id,
        organization_id=payload.organization_id,
        name=payload.name,
        description=payload.description,
        shift_hours_json=shift_hours,
    )
    db.add(team)
    await db.flush()

    db.add_all(
        TeamMember(team_id=team.id, membership_id=membership_id)
        for membership_id in valid_memberships
    )
    await db.commit()
    await db.refresh(team)
    return team, list(valid_memberships), {}


async def list_teams(
    db: AsyncSession,
    *,
    account_id: UUID,
) -> list[tuple[Team, list[UUID], dict[str, dict]]]:
    result = await db.execute(
        select(Team)
        .where(Team.account_id == account_id)
        .order_by(Team.name.asc())
    )
    rows = []
    for team in result.scalars().all():
        members = await _load_team_members(db, team.id)
        rows.append(
            (
                team,
                [row.membership_id for row in members],
                _team_member_shift_map(members),
            )
        )
    return rows


async def update_team_members(
    db: AsyncSession,
    *,
    account_id: UUID,
    team_id: UUID,
    payload: TeamUpdateMembersRequest,
) -> tuple[Team, list[UUID], dict[str, dict]]:
    from sqlalchemy import delete

    team = await db.get(Team, team_id)
    if team is None or team.account_id != account_id:
        raise ValueError("TEAM_NOT_FOUND")

    existing = await _load_team_members(db, team.id)
    existing_shifts = {
        row.membership_id: row.shift_hours_json
        for row in existing
        if isinstance(row.shift_hours_json, dict) and row.shift_hours_json
    }

    valid = await _validate_memberships_in_organization(
        db,
        account_id=account_id,
        organization_id=team.organization_id,
        membership_ids=payload.membership_ids,
    )
    await db.execute(delete(TeamMember).where(TeamMember.team_id == team.id))
    db.add_all(
        TeamMember(
            team_id=team.id,
            membership_id=membership_id,
            shift_hours_json=existing_shifts.get(membership_id),
        )
        for membership_id in valid
    )
    await db.commit()
    members = await _load_team_members(db, team.id)
    return team, list(valid), _team_member_shift_map(members)


async def update_team(
    db: AsyncSession,
    *,
    account_id: UUID,
    team_id: UUID,
    payload: TeamUpdateRequest,
) -> tuple[Team, list[UUID], dict[str, dict]]:
    from sqlalchemy import delete

    team = await db.get(Team, team_id)
    if team is None or team.account_id != account_id:
        raise ValueError("TEAM_NOT_FOUND")

    if payload.name is not None:
        team.name = payload.name.strip()
    if payload.description is not None:
        team.description = payload.description
    if payload.shift_hours_json is not None:
        team.shift_hours_json = (
            normalize_shift_hours(payload.shift_hours_json)
            if payload.shift_hours_json
            else {}
        )

    existing = await _load_team_members(db, team.id)
    existing_shifts = {
        row.membership_id: row.shift_hours_json
        for row in existing
        if isinstance(row.shift_hours_json, dict) and row.shift_hours_json
    }

    membership_ids: list[UUID]
    if payload.membership_ids is not None:
        valid = await _validate_memberships_in_organization(
            db,
            account_id=account_id,
            organization_id=team.organization_id,
            membership_ids=payload.membership_ids,
        )
        await db.execute(delete(TeamMember).where(TeamMember.team_id == team.id))
        db.add_all(
            TeamMember(
                team_id=team.id,
                membership_id=membership_id,
                shift_hours_json=existing_shifts.get(membership_id),
            )
            for membership_id in valid
        )
        membership_ids = list(valid)
    else:
        membership_ids = [row.membership_id for row in existing]

    if payload.member_shifts is not None:
        members = await _load_team_members(db, team.id)
        by_id = {row.membership_id: row for row in members}
        for item in payload.member_shifts:
            row = by_id.get(item.membership_id)
            if row is None:
                continue
            if item.shift_hours_json:
                row.shift_hours_json = normalize_shift_hours(item.shift_hours_json)
            else:
                row.shift_hours_json = None

    await db.commit()
    await db.refresh(team)
    members = await _load_team_members(db, team.id)
    return team, membership_ids, _team_member_shift_map(members)


async def delete_team(db: AsyncSession, *, account_id: UUID, team_id: UUID) -> None:
    team = await db.get(Team, team_id)
    if team is None or team.account_id != account_id:
        raise ValueError("TEAM_NOT_FOUND")
    await db.delete(team)
    await db.commit()


async def create_assignment_rule(
    db: AsyncSession,
    *,
    account_id: UUID,
    payload: AssignmentRuleCreateRequest,
) -> AssignmentRule:
    team = await db.get(Team, payload.team_id)
    if (
        team is None
        or team.account_id != account_id
        or team.organization_id != payload.organization_id
    ):
        raise ValueError("INVALID_TEAM")

    rule = AssignmentRule(account_id=account_id, **payload.model_dump())
    db.add(rule)
    await db.commit()
    await db.refresh(rule)
    return rule


async def list_assignment_rules(
    db: AsyncSession,
    *,
    account_id: UUID,
) -> list[AssignmentRule]:
    result = await db.execute(
        select(AssignmentRule)
        .where(AssignmentRule.account_id == account_id)
        .order_by(AssignmentRule.priority.asc(), AssignmentRule.created_at.asc())
    )
    return list(result.scalars().all())


async def update_assignment_rule(
    db: AsyncSession,
    *,
    account_id: UUID,
    rule_id: UUID,
    payload: AssignmentRuleUpdateRequest,
) -> AssignmentRule:
    rule = await db.get(AssignmentRule, rule_id)
    if rule is None or rule.account_id != account_id:
        raise ValueError("RULE_NOT_FOUND")

    updates = payload.model_dump(exclude_unset=True)
    if "name" in updates:
        rule.name = updates["name"]
    if "strategy" in updates:
        rule.strategy = updates["strategy"]
    if "priority" in updates:
        rule.priority = updates["priority"]
    if "is_active" in updates:
        rule.is_active = updates["is_active"]
    if "channel_id" in updates:
        rule.channel_id = updates["channel_id"]

    await db.commit()
    await db.refresh(rule)
    return rule


async def delete_assignment_rule(
    db: AsyncSession,
    *,
    account_id: UUID,
    rule_id: UUID,
) -> None:
    rule = await db.get(AssignmentRule, rule_id)
    if rule is None or rule.account_id != account_id:
        raise ValueError("RULE_NOT_FOUND")
    await db.delete(rule)
    await db.commit()


async def _matching_rules(
    db: AsyncSession,
    *,
    account_id: UUID,
    organization_id: UUID,
    channel_id: UUID | None,
) -> list[AssignmentRule]:
    result = await db.execute(
        select(AssignmentRule)
        .where(
            AssignmentRule.account_id == account_id,
            AssignmentRule.organization_id == organization_id,
            AssignmentRule.is_active.is_(True),
            (AssignmentRule.channel_id.is_(None)) | (AssignmentRule.channel_id == channel_id),
        )
        .order_by(AssignmentRule.priority.asc(), AssignmentRule.created_at.asc())
    )
    return list(result.scalars().all())


async def _open_load_for_member(
    db: AsyncSession,
    *,
    account_id: UUID,
    organization_id: UUID,
    membership_id: UUID,
) -> int:
    open_count = await db.scalar(
        select(func.count(Conversation.id)).where(
            Conversation.account_id == account_id,
            Conversation.organization_id == organization_id,
            Conversation.assigned_membership_id == membership_id,
            Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]),
        )
    )
    return int(open_count or 0)


async def _select_member_for_rule(
    db: AsyncSession,
    *,
    account_id: UUID,
    organization_id: UUID,
    rule: AssignmentRule,
    apply_round_robin_cursor: bool,
) -> tuple[Membership | None, list[dict], str | None]:
    """Pick a member for a rule. Returns (member, candidate_trace, skip_reason)."""
    team = await db.get(Team, rule.team_id)
    team_rows = await _load_team_members(db, rule.team_id)
    shift_by_membership = {row.membership_id: row.shift_hours_json for row in team_rows}
    team_shift = team.shift_hours_json if team is not None else {}

    members_result = await db.execute(
        select(Membership)
        .join(TeamMember, TeamMember.membership_id == Membership.id)
        .where(
            TeamMember.team_id == rule.team_id,
            Membership.status == MembershipStatus.ACTIVE,
        )
        .order_by(Membership.created_at.asc())
    )
    members = list(members_result.scalars().all())
    if not members:
        return None, [], "لا يوجد موظفون نشطون في فريق القاعدة"

    strategy = rule.strategy
    if hasattr(strategy, "value"):
        strategy_value = strategy.value
    else:
        strategy_value = str(strategy)

    use_shift = strategy_value == AssignmentStrategy.SHIFT_LEAST_OPEN.value
    eligible = members
    candidates: list[dict] = []

    if use_shift:
        on_shift: list[Membership] = []
        for member in members:
            member_shift = shift_by_membership.get(member.id)
            effective = member_shift if has_configured_shift(member_shift) else team_shift
            within = is_within_shift(effective)
            load = await _open_load_for_member(
                db,
                account_id=account_id,
                organization_id=organization_id,
                membership_id=member.id,
            )
            candidates.append(
                {
                    "membership_id": str(member.id),
                    "open_conversations": load,
                    "on_shift": within,
                    "selected": False,
                    "reason": (
                        f"داخل الدوام · حمل مفتوح: {load}"
                        if within
                        else "خارج الدوام الحالي"
                    ),
                }
            )
            if within:
                on_shift.append(member)
        if not on_shift:
            return None, candidates, "لا يوجد موظف داخل الدوام الحالي — تبقى المحادثة بانتظار التعيين"
        eligible = on_shift

    selected: Membership
    if strategy_value in {
        AssignmentStrategy.LEAST_OPEN.value,
        AssignmentStrategy.SHIFT_LEAST_OPEN.value,
    }:
        counts = []
        for member in eligible:
            load = await _open_load_for_member(
                db,
                account_id=account_id,
                organization_id=organization_id,
                membership_id=member.id,
            )
            counts.append((load, member.created_at, member))
            if not use_shift:
                candidates.append(
                    {
                        "membership_id": str(member.id),
                        "open_conversations": load,
                        "on_shift": None,
                        "selected": False,
                        "reason": f"حمل مفتوح: {load}",
                    }
                )
            else:
                for row in candidates:
                    if row["membership_id"] == str(member.id) and row.get("on_shift"):
                        row["open_conversations"] = load
                        row["reason"] = f"داخل الدوام · حمل مفتوح: {load}"
        selected = min(counts, key=lambda item: (item[0], item[1]))[2]
        for row in candidates:
            if row["membership_id"] == str(selected.id):
                row["selected"] = True
                prefix = "شفت ثم أقل حمل" if use_shift else "أقل حمل مفتوح"
                row["reason"] = f"{prefix} ({row.get('open_conversations')})"
    else:
        member_ids = [member.id for member in eligible]
        if rule.last_assigned_membership_id in member_ids:
            index = member_ids.index(rule.last_assigned_membership_id)
            selected = eligible[(index + 1) % len(eligible)]
        else:
            selected = eligible[0]
        if apply_round_robin_cursor:
            rule.last_assigned_membership_id = selected.id
        for member in eligible:
            candidates.append(
                {
                    "membership_id": str(member.id),
                    "open_conversations": None,
                    "on_shift": None,
                    "selected": member.id == selected.id,
                    "reason": "التالي في round-robin" if member.id == selected.id else "مرشّح",
                }
            )
    return selected, candidates, None


async def auto_assign_conversation(
    db: AsyncSession,
    *,
    conversation: Conversation,
) -> Membership | None:
    rules = await _matching_rules(
        db,
        account_id=conversation.account_id,
        organization_id=conversation.organization_id,
        channel_id=conversation.channel_id,
    )
    if not rules:
        return None

    # First matching rule by priority wins; ties keep earliest created_at (already ordered).
    for rule in rules:
        selected, _candidates, skip = await _select_member_for_rule(
            db,
            account_id=conversation.account_id,
            organization_id=conversation.organization_id,
            rule=rule,
            apply_round_robin_cursor=True,
        )
        if selected is None:
            continue
        conversation.assigned_membership_id = selected.id
        return selected
    return None


async def simulate_assignment(
    db: AsyncSession,
    *,
    account_id: UUID,
    organization_id: UUID,
    channel_id: UUID | None = None,
    team_id: UUID | None = None,
) -> dict:
    """Dry-run routing without assigning a real conversation."""
    from app.models.user import User

    organization = await db.get(Organization, organization_id)
    if organization is None or organization.account_id != account_id:
        raise ValueError("INVALID_ORGANIZATION")

    waiting = int(
        (
            await db.scalar(
                select(func.count(Conversation.id)).where(
                    Conversation.account_id == account_id,
                    Conversation.organization_id == organization_id,
                    Conversation.assigned_membership_id.is_(None),
                    Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]),
                    *([Conversation.channel_id == channel_id] if channel_id else []),
                )
            )
        )
        or 0
    )

    rules = await _matching_rules(
        db,
        account_id=account_id,
        organization_id=organization_id,
        channel_id=channel_id,
    )
    if team_id:
        rules = [rule for rule in rules if rule.team_id == team_id]

    considered: list[dict] = []
    winner = None
    selected_member = None
    candidates: list[dict] = []
    outcome = "no_rule"
    reason = "لا توجد قاعدة نشطة مطابقة للفرع والقناة"

    for index, rule in enumerate(rules):
        member, member_trace, skip = await _select_member_for_rule(
            db,
            account_id=account_id,
            organization_id=organization_id,
            rule=rule,
            apply_round_robin_cursor=False,
        )
        entry = {
            "rule_id": str(rule.id),
            "rule_name": rule.name,
            "priority": rule.priority,
            "strategy": rule.strategy.value if hasattr(rule.strategy, "value") else str(rule.strategy),
            "team_id": str(rule.team_id),
            "channel_id": str(rule.channel_id) if rule.channel_id else None,
            "skipped": member is None,
            "skip_reason": skip,
            "would_win": False,
        }
        if winner is None and member is not None:
            winner = rule
            selected_member = member
            candidates = member_trace
            entry["would_win"] = True
            outcome = "assigned"
            reason = (
                f"القاعدة ذات الأولوية {rule.priority} فازت"
                + (" — تعادل الأولوية يُحسم بأقدم قاعدة" if index > 0 and rules[0].priority == rule.priority else "")
            )
        elif winner is None and member is None:
            entry["skip_reason"] = skip or "لا يوجد موظف متاح"
        considered.append(entry)

    if winner is None and rules:
        outcome = "unassigned_queue"
        reason = (
            "وُجدت قواعد مطابقة لكن لا يوجد موظف نشط متاح؛ "
            f"تبقى المحادثة بانتظار التعيين ({waiting} محادثة حالياً بدون مسؤول)."
        )
    elif winner is None:
        outcome = "unassigned_queue"
        reason = (
            "لا توجد قاعدة مطابقة؛ المحادثة تدخل طابور الانتظار "
            f"({waiting} محادثة بانتظار التعيين لهذا النطاق)."
        )

    assignee_name = None
    assignee_id = None
    if selected_member is not None:
        assignee_id = str(selected_member.id)
        user = await db.get(User, selected_member.user_id)
        assignee_name = user.full_name if user else None

    winning_rule = next((item for item in considered if item["would_win"]), None)
    return {
        "dry_run": True,
        "organization_id": str(organization_id),
        "channel_id": str(channel_id) if channel_id else None,
        "waiting_conversations": waiting,
        "outcome": outcome,
        "reason": reason,
        "winning_rule": winning_rule,
        "expected_membership_id": assignee_id,
        "expected_member_name": assignee_name,
        "candidates": candidates,
        "considered_rules": considered,
        "tie_break_rule": "أقل priority أولاً، ثم أقدم created_at",
        "absence_behavior": (
            "عند غياب الموظفين أو خروج الجميع من الدوام الحالي "
            "تبقى المحادثة بدون مسؤول في طابور الانتظار"
        ),
    }


async def waiting_assignment_summary(
    db: AsyncSession,
    *,
    account_id: UUID,
    membership: Membership,
    organization_id: UUID | None = None,
) -> dict:
    """Count open/pending unassigned conversations matching the inbox assignment queue.

    Uses the same permission and channel scoping as GET /conversations with
    inbox_scope=unassigned&open_only=true&engaged_only=false.
    """
    from datetime import UTC, datetime

    from app.models.contact import Contact
    from app.services.conversations import (
        _accessible_channel_ids,
        _limited_to_assigned_conversations,
    )

    now = datetime.now(UTC)
    if _limited_to_assigned_conversations(membership):
        return {
            "waiting_assignment_count": 0,
            "oldest_waiting_minutes": None,
            "oldest_waiting_at": None,
            "oldest_waiting_reason": None,
            "organization_id": str(organization_id) if organization_id else None,
            "scope_label_key": "branch" if organization_id else "all",
        }

    query = (
        select(Conversation.last_message_at, Conversation.created_at)
        .join(Contact, Contact.id == Conversation.contact_id)
        .where(
            Conversation.account_id == account_id,
            Conversation.deleted_at.is_(None),
            Contact.deleted_at.is_(None),
            Conversation.archived_at.is_(None),
            Conversation.assigned_membership_id.is_(None),
            Conversation.status.in_([ConversationStatus.OPEN, ConversationStatus.PENDING]),
            (Conversation.snoozed_until.is_(None)) | (Conversation.snoozed_until <= now),
        )
    )
    if organization_id is not None:
        query = query.where(Conversation.organization_id == organization_id)

    accessible = await _accessible_channel_ids(
        db, account_id=account_id, membership=membership
    )
    if accessible is not None:
        query = query.where(Conversation.channel_id.in_(accessible))

    rows = list((await db.execute(query)).all())
    count = len(rows)
    oldest_at = None
    oldest_minutes = None
    for last_message_at, created_at in rows:
        candidate = last_message_at or created_at
        if candidate is None:
            continue
        if candidate.tzinfo is None:
            candidate = candidate.replace(tzinfo=UTC)
        if oldest_at is None or candidate < oldest_at:
            oldest_at = candidate
    if oldest_at is not None:
        oldest_minutes = max(0, int((now - oldest_at).total_seconds() // 60))

    return {
        "waiting_assignment_count": count,
        "oldest_waiting_minutes": oldest_minutes,
        "oldest_waiting_at": oldest_at.isoformat() if oldest_at else None,
        # No persisted assignment-queue reason field — never invent one.
        "oldest_waiting_reason": None,
        "organization_id": str(organization_id) if organization_id else None,
        "scope_label_key": "branch" if organization_id else "all",
    }
