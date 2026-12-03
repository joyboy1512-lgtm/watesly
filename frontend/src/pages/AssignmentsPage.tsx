import { FormEvent, Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import {
  type AssignmentRule,
  type AssignmentStrategy,
  type AssignmentTeam,
  type ShiftDayKey,
  type ShiftHours,
  buildWaitingAssignmentInboxHref,
  channelsForBranch,
  DEFAULT_SHIFT_HOURS,
  employeesForBranch,
  formatStrategy,
  hasConfiguredShift,
  normalizeShiftHours,
  SHIFT_DAY_KEYS,
  SHIFT_DAY_LABELS,
  STRATEGY_HINTS,
  teamsForBranch,
  waitingAssignmentScopeLabel
} from "../lib/assignmentHelpers";
import { formatWaitingExactTime, formatWaitingMinutes } from "../lib/inboxHelpers";
import { useSetWorkspaceOrganization, useWorkspaceOrganizationId } from "../hooks/useWorkspace";
import { formatRoleLabel, type Employee } from "../lib/teamHelpers";
import { toastStore } from "../stores/toast";

type Organization = { id: string; name: string };
type Channel = { id: string; name: string; organization_id: string };

function ShiftHoursEditor({
  value,
  onChange,
  disabled = false
}: {
  value: ShiftHours;
  onChange: (next: ShiftHours) => void;
  disabled?: boolean;
}) {
  function toggleDay(day: ShiftDayKey, enabled: boolean) {
    onChange({
      ...value,
      days: {
        ...value.days,
        [day]: enabled ? ["09:00", "18:00"] : null
      }
    });
  }

  function setDayTime(day: ShiftDayKey, index: 0 | 1, time: string) {
    const current = value.days[day];
    const slot: [string, string] = Array.isArray(current) ? [current[0], current[1]] : ["09:00", "18:00"];
    slot[index] = time;
    onChange({
      ...value,
      days: {
        ...value.days,
        [day]: slot
      }
    });
  }

  return (
    <div className="assignments-shift-editor">
      <div className="assignments-shift-head">
        <strong>دوام الفريق</strong>
        <small>يُستخدم مع استراتيجية «الدوام ثم الأقل حملاً»</small>
      </div>
      <label className="assignments-field">
        <span>المنطقة الزمنية</span>
        <input
          value={value.timezone}
          onChange={(e) => onChange({ ...value, timezone: e.target.value })}
          disabled={disabled}
          placeholder="Asia/Kuwait"
        />
      </label>
      <div className="assignments-shift-days">
        {SHIFT_DAY_KEYS.map((day) => {
          const slot = value.days[day];
          const enabled = Array.isArray(slot);
          return (
            <div key={day} className={`assignments-shift-day${enabled ? " is-on" : ""}`}>
              <label className="assignments-shift-day-toggle">
                <input
                  type="checkbox"
                  checked={enabled}
                  disabled={disabled}
                  onChange={(e) => toggleDay(day, e.target.checked)}
                />
                <span>{SHIFT_DAY_LABELS[day]}</span>
              </label>
              {enabled ? (
                <div className="assignments-shift-times">
                  <input
                    type="time"
                    value={slot?.[0] ?? "09:00"}
                    disabled={disabled}
                    onChange={(e) => setDayTime(day, 0, e.target.value)}
                  />
                  <span>إلى</span>
                  <input
                    type="time"
                    value={slot?.[1] ?? "18:00"}
                    disabled={disabled}
                    onChange={(e) => setDayTime(day, 1, e.target.value)}
                  />
                </div>
              ) : (
                <small className="hint-text">إيقاف</small>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StrategyPicker({
  value,
  onChange,
  name,
  warnNoShift = false
}: {
  value: AssignmentStrategy;
  onChange: (next: AssignmentStrategy) => void;
  name: string;
  warnNoShift?: boolean;
}) {
  return (
    <div className="assignments-strategy-block">
      <div className="assignments-shift-head">
        <strong>طريقة التوزيع</strong>
        <small>يُفعَّل تلقائياً مع حفظ الفريق</small>
      </div>
      <div className="assignments-strategy-grid">
        {(["shift_least_open", "least_open", "round_robin"] as AssignmentStrategy[]).map((item) => (
          <label key={item} className={`assignments-strategy-card ${value === item ? "active" : ""}`}>
            <input
              type="radio"
              name={name}
              value={item}
              checked={value === item}
              onChange={() => onChange(item)}
            />
            <strong>{formatStrategy(item)}</strong>
            <small>{STRATEGY_HINTS[item]}</small>
          </label>
        ))}
      </div>
      {warnNoShift && value === "shift_least_open" && (
        <p className="assignments-form-warning">
          لم يُضبط دوام لهذا الفريق — بدون دوام سيُعامل الجميع كمتاحين.
        </p>
      )}
    </div>
  );
}


export default function AssignmentsPage() {
  const client = useQueryClient();
  const workspaceOrganizationId = useWorkspaceOrganizationId();
  const setWorkspaceOrganizationId = useSetWorkspaceOrganization();
  const [organizationId, setOrganizationId] = useState("");
  const [teamName, setTeamName] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [teamShiftHours, setTeamShiftHours] = useState<ShiftHours>(DEFAULT_SHIFT_HOURS);
  const [strategy, setStrategy] = useState<AssignmentStrategy>("shift_least_open");
  const [memberSearch, setMemberSearch] = useState("");
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<AssignmentTeam | null>(null);
  const [editMembers, setEditMembers] = useState<string[]>([]);
  const [editMemberSearch, setEditMemberSearch] = useState("");
  const [editShiftHours, setEditShiftHours] = useState<ShiftHours>(DEFAULT_SHIFT_HOURS);
  const [editStrategy, setEditStrategy] = useState<AssignmentStrategy>("shift_least_open");
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);
  const [savingTeam, setSavingTeam] = useState(false);
  const [simChannelId, setSimChannelId] = useState("");
  const [simTeamId, setSimTeamId] = useState("");
  const [simText, setSimText] = useState("مرحبا، أريد معرفة السعر");
  const [simResult, setSimResult] = useState<{
    outcome: string;
    reason: string;
    expected_member_name?: string | null;
    waiting_conversations?: number;
    considered_rules?: Array<{ rule_name: string; priority: number; would_win: boolean; skipped: boolean; skip_reason?: string | null }>;
    candidates?: Array<{ membership_id: string; selected: boolean; reason: string; open_conversations?: number | null }>;
    absence_behavior?: string;
    tie_break_rule?: string;
  } | null>(null);
  const [simulating, setSimulating] = useState(false);

  const organizations = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => (await api.get<Organization[]>("/organizations")).data
  });
  const channels = useQuery({
    queryKey: ["channels"],
    queryFn: async () => (await api.get<Channel[]>("/channels")).data
  });
  const employees = useQuery({
    queryKey: ["employees"],
    queryFn: async () => (await api.get<Employee[]>("/team/employees")).data
  });
  const teams = useQuery({
    queryKey: ["assignment-teams"],
    queryFn: async () => (await api.get<AssignmentTeam[]>("/assignments/teams")).data
  });
  const rules = useQuery({
    queryKey: ["assignment-rules"],
    queryFn: async () => (await api.get<AssignmentRule[]>("/assignments/rules")).data
  });
  const waitingSummary = useQuery({
    queryKey: ["assignment-waiting-summary", workspaceOrganizationId],
    queryFn: async () =>
      (
        await api.get<{
          waiting_assignment_count: number;
          oldest_waiting_minutes?: number | null;
          oldest_waiting_at?: string | null;
          oldest_waiting_reason?: string | null;
          organization_id?: string | null;
        }>("/assignments/waiting-summary", {
          params: workspaceOrganizationId ? { organization_id: workspaceOrganizationId } : undefined
        })
      ).data,
    refetchInterval: 60_000
  });
  const supervisor = useQuery({
    queryKey: ["supervisor-summary"],
    queryFn: async () =>
      (
        await api.get<{
          waiting_conversations: number;
          snoozed_conversations: number;
          sla_breached_conversations: number;
          unresolved_over_1h?: number;
        }>("/inbox-tools/supervisor-summary")
      ).data,
    refetchInterval: 60_000
  });

  useEffect(() => {
    if (!workspaceOrganizationId) return;
    setOrganizationId((current) => current || workspaceOrganizationId);
  }, [workspaceOrganizationId]);

  const orgMap = useMemo(
    () => new Map((organizations.data ?? []).map((item) => [item.id, item.name])),
    [organizations.data]
  );
  const channelMap = useMemo(
    () => new Map((channels.data ?? []).map((item) => [item.id, item.name])),
    [channels.data]
  );
  const employeeMap = useMemo(
    () => new Map((employees.data ?? []).map((item) => [item.membership_id, item])),
    [employees.data]
  );

  const branchScopeId = workspaceOrganizationId;
  const visibleTeams = useMemo(
    () => teamsForBranch(teams.data ?? [], branchScopeId),
    [teams.data, branchScopeId]
  );
  const visibleRules = useMemo(() => {
    const rows = rules.data ?? [];
    if (!branchScopeId) return rows;
    return rows.filter((item) => item.organization_id === branchScopeId);
  }, [rules.data, branchScopeId]);

  const branchEmployees = useMemo(
    () => employeesForBranch(employees.data ?? [], organizationId),
    [employees.data, organizationId]
  );
  const filteredBranchEmployees = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    if (!query) return branchEmployees;
    return branchEmployees.filter(
      (item) =>
        item.full_name.toLowerCase().includes(query) ||
        formatRoleLabel(item.role).includes(query)
    );
  }, [branchEmployees, memberSearch]);

  const activeRulesCount = useMemo(
    () => visibleRules.filter((item) => item.is_active).length,
    [visibleRules]
  );
  const hasActiveRule = activeRulesCount > 0;

  const stats = useMemo(() => ({
    teams: visibleTeams.length,
    rules: activeRulesCount,
    members: visibleTeams.reduce((sum, item) => sum + item.membership_ids.length, 0)
  }), [visibleTeams, activeRulesCount]);

  const waitingCount = waitingSummary.data?.waiting_assignment_count ?? 0;
  const waitingScopeLabel = waitingAssignmentScopeLabel(
    branchScopeId,
    branchScopeId ? orgMap.get(branchScopeId) : null
  );
  const waitingInboxHref = buildWaitingAssignmentInboxHref(branchScopeId || null);

  function rulesForTeam(teamIdValue: string): AssignmentRule[] {
    return (rules.data ?? []).filter((item) => item.team_id === teamIdValue);
  }

  function primaryRuleForTeam(teamIdValue: string): AssignmentRule | null {
    const teamRules = rulesForTeam(teamIdValue);
    return (
      teamRules.find((item) => item.is_active && !item.channel_id) ??
      teamRules.find((item) => item.is_active) ??
      teamRules[0] ??
      null
    );
  }

  async function activateTeamRule(team: AssignmentTeam, nextStrategy: AssignmentStrategy) {
    const existing = primaryRuleForTeam(team.id);
    if (existing) {
      await api.patch(`/assignments/rules/${existing.id}`, {
        strategy: nextStrategy,
        is_active: true
      });
      return;
    }
    await api.post("/assignments/rules", {
      organization_id: team.organization_id,
      channel_id: null,
      team_id: team.id,
      name: `توزيع ${team.name}`,
      strategy: nextStrategy,
      priority: 100,
      is_active: true
    });
  }

  async function createTeam(event: FormEvent) {
    event.preventDefault();
    if (selectedMembers.length === 0) return;
    setCreatingTeam(true);
    try {
      const response = await api.post<AssignmentTeam>("/assignments/teams", {
        organization_id: organizationId,
        name: teamName.trim(),
        description: null,
        membership_ids: selectedMembers,
        shift_hours_json: teamShiftHours
      });
      await activateTeamRule(response.data, strategy);
      setTeamName("");
      setSelectedMembers([]);
      setMemberSearch("");
      setTeamShiftHours(DEFAULT_SHIFT_HOURS);
      setStrategy("shift_least_open");
      setOrganizationId(response.data.organization_id);
      setWorkspaceOrganizationId(response.data.organization_id);
      setCreateOpen(false);
      await client.invalidateQueries({ queryKey: ["assignment-teams"] });
      await client.invalidateQueries({ queryKey: ["assignment-rules"] });
      await client.invalidateQueries({ queryKey: ["assignment-waiting-summary"] });
      toastStore.getState().show("تم إنشاء الفريق وتفعيل التوزيع تلقائياً.", "success");
    } catch {
      toastStore.getState().show("تعذر إنشاء الفريق أو تفعيل التوزيع.", "error");
    } finally {
      setCreatingTeam(false);
    }
  }

  function selectAllMembers() {
    setSelectedMembers(filteredBranchEmployees.map((item) => item.membership_id));
  }

  function clearMembers() {
    setSelectedMembers([]);
  }

  function openTeamEditor(team: AssignmentTeam) {
    const primary = primaryRuleForTeam(team.id);
    setEditingTeam(team);
    setEditMembers([...team.membership_ids]);
    setEditMemberSearch("");
    setEditShiftHours(
      hasConfiguredShift(team.shift_hours_json)
        ? normalizeShiftHours(team.shift_hours_json)
        : DEFAULT_SHIFT_HOURS
    );
    setEditStrategy((primary?.strategy as AssignmentStrategy) || "shift_least_open");
    setExpandedTeamId(team.id);
  }

  const editBranchEmployees = useMemo(() => {
    if (!editingTeam) return [];
    const rows = employeesForBranch(employees.data ?? [], editingTeam.organization_id);
    const query = editMemberSearch.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter(
      (item) =>
        item.full_name.toLowerCase().includes(query) ||
        formatRoleLabel(item.role).includes(query)
    );
  }, [editingTeam, employees.data, editMemberSearch]);

  async function saveTeamMembers() {
    if (!editingTeam) return;
    setSavingTeam(true);
    try {
      const response = await api.patch<AssignmentTeam>(`/assignments/teams/${editingTeam.id}`, {
        membership_ids: editMembers,
        shift_hours_json: editShiftHours
      });
      await activateTeamRule(response.data, editStrategy);
      await client.invalidateQueries({ queryKey: ["assignment-teams"] });
      await client.invalidateQueries({ queryKey: ["assignment-rules"] });
      setEditingTeam(null);
      toastStore.getState().show("تم حفظ الفريق وتفعيل طريقة التوزيع.", "success");
    } catch {
      toastStore.getState().show("تعذر تحديث الفريق.", "error");
    } finally {
      setSavingTeam(false);
    }
  }

  async function deleteTeamItem(team: AssignmentTeam) {
    if (!window.confirm(`حذف فريق «${team.name}» وجميع قواعده؟`)) return;
    try {
      await api.delete(`/assignments/teams/${team.id}`);
      await client.invalidateQueries({ queryKey: ["assignment-teams"] });
      await client.invalidateQueries({ queryKey: ["assignment-rules"] });
      toastStore.getState().show("تم حذف الفريق.", "success");
    } catch {
      toastStore.getState().show("تعذر حذف الفريق.", "error");
    }
  }

  async function toggleRule(rule: AssignmentRule) {
    await api.patch(`/assignments/rules/${rule.id}`, { is_active: !rule.is_active });
    await client.invalidateQueries({ queryKey: ["assignment-rules"] });
  }

  async function runSimulation() {
    const orgId = branchScopeId || organizationId;
    if (!orgId) {
      toastStore.getState().show("اختر الفرع أولاً لاختبار التوزيع.", "error");
      return;
    }
    setSimulating(true);
    try {
      const response = await api.post("/assignments/simulate", {
        organization_id: orgId,
        channel_id: simChannelId || null,
        team_id: simTeamId || null,
        sample_text: simText
      });
      setSimResult(response.data);
    } catch {
      toastStore.getState().show("تعذر تشغيل محاكاة التوزيع.", "error");
    } finally {
      setSimulating(false);
    }
  }

  async function deleteRuleItem(rule: AssignmentRule) {
    if (!window.confirm(`حذف قاعدة «${rule.name}»؟`)) return;
    await api.delete(`/assignments/rules/${rule.id}`);
    await client.invalidateQueries({ queryKey: ["assignment-rules"] });
    toastStore.getState().show("تم حذف القاعدة.", "success");
  }

  function renderMemberChips(membershipIds: string[]) {
    if (membershipIds.length === 0) {
      return <span className="admin-chip admin-chip-muted">لا يوجد أعضاء</span>;
    }
    return (
      <div className="admin-chip-row">
        {membershipIds.map((id) => {
          const employee = employeeMap.get(id);
          return (
            <span key={id} className="admin-chip">
              {employee?.full_name ?? id.slice(0, 8)}
            </span>
          );
        })}
      </div>
    );
  }

  const createForm = (
    <form className="assignments-setup-form assignments-create-form" onSubmit={createTeam}>
      <div className="assignments-field-grid">
        <label className="assignments-field">
          <span>فرع الفريق</span>
          <select
            value={organizationId}
            onChange={(e) => {
              setOrganizationId(e.target.value);
              setSelectedMembers([]);
              setMemberSearch("");
            }}
            required
          >
            <option value="">اختر فرع الفريق</option>
            {(organizations.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>
        <label className="assignments-field">
          <span>اسم الفريق</span>
          <input
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="مثال: فريق المبيعات"
            required
          />
        </label>
      </div>

      <div className="assignments-create-split">
        <div className="assignments-members-box">
          <div className="assignments-members-toolbar">
            <label className="assignments-field assignments-field-grow">
              <span>أعضاء الفريق ({selectedMembers.length} محدد)</span>
              <input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="بحث بالاسم أو الدور…"
                disabled={!organizationId}
              />
            </label>
            <div className="assignments-members-actions">
              <button type="button" className="secondary-button" onClick={selectAllMembers} disabled={!organizationId || filteredBranchEmployees.length === 0}>
                تحديد الكل
              </button>
              <button type="button" className="secondary-button" onClick={clearMembers} disabled={selectedMembers.length === 0}>
                إلغاء
              </button>
            </div>
          </div>
          <div className="assignments-member-picker assignments-member-picker-tall">
            {!organizationId && <small className="hint-text">اختر فرع الفريق أولاً لعرض الموظفين.</small>}
            {organizationId && filteredBranchEmployees.length === 0 && (
              <small className="hint-text">لا يوجد موظفون نشطون في هذا الفرع.</small>
            )}
            {filteredBranchEmployees.map((item) => (
              <label key={item.membership_id} className={`assignments-member-row${selectedMembers.includes(item.membership_id) ? " is-selected" : ""}`}>
                <input
                  type="checkbox"
                  checked={selectedMembers.includes(item.membership_id)}
                  onChange={(e) =>
                    setSelectedMembers((current) =>
                      e.target.checked
                        ? [...current, item.membership_id]
                        : current.filter((id) => id !== item.membership_id)
                    )
                  }
                />
                <span className="assignments-member-name">{item.full_name}</span>
                <span className="assignments-member-role">{formatRoleLabel(item.role)}</span>
              </label>
            ))}
          </div>
        </div>
        <ShiftHoursEditor value={teamShiftHours} onChange={setTeamShiftHours} disabled={!organizationId} />
      </div>

      <StrategyPicker
        name="create-strategy"
        value={strategy}
        onChange={setStrategy}
        warnNoShift={!hasConfiguredShift(teamShiftHours)}
      />

      <div className="assignments-create-actions">
        <button type="button" className="secondary-button" onClick={() => setCreateOpen(false)}>
          إلغاء
        </button>
        <button
          className="assignments-primary-btn assignments-form-submit"
          type="submit"
          disabled={creatingTeam || !organizationId || !teamName.trim() || selectedMembers.length === 0}
        >
          {creatingTeam ? "جاري الحفظ…" : "حفظ وتفعيل التوزيع"}
        </button>
      </div>
    </form>
  );

  return (
    <main className="page assignments-page">
      <header className="page-header assignments-hero assignments-hero-compact">
        <div className="assignments-hero-copy">
          <h1>الفرق والتوزيع</h1>
          <p>راجع المحادثات المنتظرة، ثم الفرق وقواعد التوزيع التلقائي.</p>
        </div>
        <div className="assignments-scope-chip" title="نفس محدد الفرع في الشريط العلوي">
          <span>النطاق</span>
          <strong>{branchScopeId ? (orgMap.get(branchScopeId) ?? "فرع محدد") : "كل الفروع"}</strong>
        </div>
      </header>

      <section className="assignments-metrics" aria-label="مؤشرات التوزيع">
        <article className="assignments-waiting-card">
          <div className="assignments-waiting-copy">
            <span className="assignments-waiting-kicker">{waitingScopeLabel}</span>
            <strong className="assignments-waiting-count">
              {waitingSummary.isLoading ? "…" : waitingCount.toLocaleString("ar")}
            </strong>
            {waitingCount > 0 && waitingSummary.data?.oldest_waiting_minutes != null && (
              <p className="assignments-waiting-meta">
                أقدم انتظار: {formatWaitingMinutes(waitingSummary.data.oldest_waiting_minutes)}
                {waitingSummary.data.oldest_waiting_at
                  ? ` · منذ ${formatWaitingExactTime(waitingSummary.data.oldest_waiting_at)}`
                  : ""}
              </p>
            )}
            {waitingCount > 0 && waitingSummary.data?.oldest_waiting_reason && (
              <p className="assignments-waiting-meta">السبب: {waitingSummary.data.oldest_waiting_reason}</p>
            )}
            {waitingCount === 0 && !waitingSummary.isLoading && (
              <p className="assignments-waiting-meta">لا توجد محادثات مفتوحة بانتظار التعيين في هذا النطاق.</p>
            )}
          </div>
          <Link className="assignments-waiting-cta" to={waitingInboxHref}>
            عرض المحادثات المنتظرة
          </Link>
        </article>

        <article className="assignments-metric-card">
          <span>فرق التوزيع</span>
          <strong>{stats.teams}</strong>
        </article>
        <article className="assignments-metric-card">
          <span>قواعد مفعّلة</span>
          <strong>{stats.rules}</strong>
        </article>
      </section>

      <section className={`assignments-setup-banner ${hasActiveRule ? "ready" : "pending"}`}>
        <div>
          <strong>{hasActiveRule ? "توجد قاعدة توزيع مفعّلة" : "لا توجد قاعدة توزيع مفعّلة"}</strong>
          <small>
            {hasActiveRule
              ? `${activeRulesCount} قاعدة نشطة ضمن النطاق الحالي.`
              : "أنشئ فريقاً واختر طريقة التوزيع ثم احفظ لتفعيل التوزيع التلقائي."}
          </small>
        </div>
        <span className="assignments-setup-status">{hasActiveRule ? "مفعّل" : "غير مفعّل"}</span>
      </section>

      {branchScopeId && visibleTeams.length === 0 && (
        <div className="card assignments-empty-cta">
          <strong>لا توجد فرق في هذا الفرع</strong>
          <p className="hint-text">الفرع محدد من الشريط العلوي، لكن بلا فرق بعد.</p>
          <button
            type="button"
            className="whatsapp-button"
            onClick={() => {
              setOrganizationId(branchScopeId);
              setCreateOpen(true);
            }}
          >
            إنشاء أول فريق
          </button>
        </div>
      )}

      <section className="card admin-table-card assignments-table-card">
        <div className="admin-table-header assignments-table-title">
          <div>
            <h2>فرق وقواعد التوزيع</h2>
            <small>
              {visibleTeams.length} فريق · {activeRulesCount} قاعدة مفعّلة
            </small>
          </div>
          <div className="assignments-table-actions">
            <button type="button" className="secondary-button" onClick={() => setToolsOpen((v) => !v)}>
              {toolsOpen ? "إخفاء الاختبار" : "اختبر التوزيع"}
            </button>
            <button
              type="button"
              className="assignments-primary-btn"
              onClick={() => {
                if (branchScopeId) setOrganizationId(branchScopeId);
                setCreateOpen(true);
              }}
            >
              إنشاء فريق
            </button>
          </div>
        </div>

        {createOpen && (
          <div className="assignments-inline-create">
            <div className="assignments-form-head">
              <div>
                <h2>إنشاء فريق وتفعيل التوزيع</h2>
                <small>الأعضاء + الدوام + طريقة التوزيع</small>
              </div>
            </div>
            {createForm}
          </div>
        )}

        <div className="admin-table-wrap">
          <table className="admin-erp-table assignments-erp-table">
            <thead>
              <tr>
                <th>الفريق</th>
                <th>الفرع</th>
                <th>الأعضاء</th>
                <th>الدوام</th>
                <th>القواعد</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {visibleTeams.length === 0 && (
                <tr><td colSpan={6} className="admin-table-empty">لا توجد فرق في النطاق الحالي.</td></tr>
              )}
              {visibleTeams.map((team) => {
                const teamRules = rulesForTeam(team.id);
                const activeCount = teamRules.filter((item) => item.is_active).length;
                const expanded = expandedTeamId === team.id;
                return (
                  <Fragment key={team.id}>
                    <tr className={expanded ? "assignments-team-row is-expanded" : "assignments-team-row"}>
                      <td><strong>{team.name}</strong></td>
                      <td>{orgMap.get(team.organization_id) ?? "—"}</td>
                      <td>{renderMemberChips(team.membership_ids)}</td>
                      <td>
                        <span className={hasConfiguredShift(team.shift_hours_json) ? "admin-chip admin-chip-whatsapp" : "admin-chip admin-chip-muted"}>
                          {hasConfiguredShift(team.shift_hours_json) ? "دوام محدد" : "بدون دوام"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="assignments-rules-toggle"
                          onClick={() => setExpandedTeamId(expanded ? null : team.id)}
                          aria-expanded={expanded}
                        >
                          {teamRules.length === 0
                            ? "لا توجد قواعد"
                            : `${activeCount} مفعّلة / ${teamRules.length}`}
                          <span aria-hidden>{expanded ? "▴" : "▾"}</span>
                        </button>
                      </td>
                      <td>
                        <div className="admin-actions">
                          <button type="button" className="secondary-button assignments-action-btn" onClick={() => openTeamEditor(team)}>تعديل</button>
                          <button type="button" className="secondary-button assignments-action-btn assignments-action-danger" onClick={() => void deleteTeamItem(team)}>حذف</button>
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="assignments-team-rules-row">
                        <td colSpan={6}>
                          <div className="assignments-team-rules-panel">
                            <div className="assignments-team-rules-head">
                              <strong>توزيع فريق {team.name}</strong>
                              <button type="button" className="secondary-button assignments-action-btn" onClick={() => openTeamEditor(team)}>
                                تعديل الطريقة
                              </button>
                            </div>
                            {teamRules.length === 0 ? (
                              <p className="hint-text">لا يوجد توزيع مفعّل بعد. افتح التعديل واختر طريقة التوزيع ثم احفظ.</p>
                            ) : (
                              <div className="assignments-team-rules-list">
                                {teamRules.map((item) => (
                                  <article key={item.id} className="assignments-team-rule-card">
                                    <div className="assignments-team-rule-main">
                                      <strong>{item.name}</strong>
                                      <div className="admin-chip-row">
                                        <span className="admin-chip">{item.channel_id ? (channelMap.get(item.channel_id) ?? "قناة") : "كل القنوات"}</span>
                                        <span className="admin-chip admin-chip-whatsapp">{formatStrategy(item.strategy)}</span>
                                        <span className="assignments-priority-badge">أولوية {item.priority}</span>
                                        <span className={item.is_active ? "admin-status admin-status-active" : "admin-status admin-status-offline"}>
                                          {item.is_active ? "مفعّلة" : "متوقفة"}
                                        </span>
                                      </div>
                                    </div>
                                    <div className="admin-actions">
                                      <button type="button" className="secondary-button assignments-action-btn" onClick={() => void toggleRule(item)}>
                                        {item.is_active ? "إيقاف" : "تفعيل"}
                                      </button>
                                      <button type="button" className="secondary-button assignments-action-btn assignments-action-danger" onClick={() => void deleteRuleItem(item)}>حذف</button>
                                    </div>
                                  </article>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {toolsOpen && (
        <section className="assignments-tools">
          <div className="assignments-tools-head">
            <h2>اختبر التوزيع</h2>
            <small>محاكاة فقط — لا تُعيَّن محادثة حقيقية</small>
          </div>
          <div className="assignments-tools-grid">
            <section className="card assignments-simulate-card">
              <div className="assignments-sim-grid">
                <label className="field-label">
                  <span>القناة</span>
                  <select value={simChannelId} onChange={(e) => setSimChannelId(e.target.value)}>
                    <option value="">أي قناة / عامة</option>
                    {channelsForBranch(channels.data ?? [], branchScopeId || organizationId).map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  <span>فريق (اختياري)</span>
                  <select value={simTeamId} onChange={(e) => setSimTeamId(e.target.value)}>
                    <option value="">كل القواعد المطابقة</option>
                    {visibleTeams.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  <span>نص الرسالة التجريبية</span>
                  <input value={simText} onChange={(e) => setSimText(e.target.value)} />
                </label>
                <button type="button" className="whatsapp-button" disabled={simulating} onClick={() => void runSimulation()}>
                  {simulating ? "جاري الاختبار…" : "اختبر التوزيع"}
                </button>
              </div>
              {simResult && (
                <div className="assignments-sim-result">
                  <p><strong>النتيجة:</strong> {simResult.outcome === "assigned" ? "تعيين متوقع" : "طابور انتظار"}</p>
                  <p>{simResult.reason}</p>
                  {simResult.expected_member_name && <p>الموظف المتوقع: <strong>{simResult.expected_member_name}</strong></p>}
                  <p className="hint-text">محادثات بانتظار التعيين الآن: {simResult.waiting_conversations ?? 0}</p>
                  <p className="hint-text">{simResult.tie_break_rule}</p>
                  <p className="hint-text">{simResult.absence_behavior}</p>
                  {(simResult.candidates ?? []).length > 0 && (
                    <ul>
                      {(simResult.candidates ?? []).map((item) => (
                        <li key={item.membership_id}>
                          {employeeMap.get(item.membership_id)?.full_name ?? item.membership_id.slice(0, 8)}
                          {" — "}
                          {item.reason}
                          {item.open_conversations != null ? ` (حمل ${item.open_conversations})` : ""}
                          {item.selected ? " ✓" : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            <section className="supervisor-strip assignments-supervisor" aria-label="ملخص المشرف">
              <div className="supervisor-strip-item">
                <span>تنتظر رداً</span>
                <strong>{supervisor.isLoading ? "…" : supervisor.data?.waiting_conversations ?? 0}</strong>
              </div>
              <div className="supervisor-strip-item">
                <span>مؤجلة</span>
                <strong>{supervisor.isLoading ? "…" : supervisor.data?.snoozed_conversations ?? 0}</strong>
              </div>
              <div className="supervisor-strip-item supervisor-strip-alert">
                <span>تجاوز SLA</span>
                <strong>{supervisor.isLoading ? "…" : supervisor.data?.sla_breached_conversations ?? 0}</strong>
              </div>
              <div className="supervisor-strip-item supervisor-strip-alert">
                <span>+1 ساعة</span>
                <strong>{supervisor.isLoading ? "…" : supervisor.data?.unresolved_over_1h ?? 0}</strong>
              </div>
            </section>
          </div>
        </section>
      )}

      {editingTeam && (
        <div className="modal-overlay" onClick={() => setEditingTeam(null)}>
          <div className="modal-card assignments-modal assignments-modal-wide" onClick={(event) => event.stopPropagation()}>
            <header className="modal-header">
              <div>
                <h2>تعديل فريق {editingTeam.name}</h2>
                <small>{orgMap.get(editingTeam.organization_id)}</small>
              </div>
              <button type="button" className="secondary-button" onClick={() => setEditingTeam(null)}>إغلاق</button>
            </header>

            <div className="assignments-modal-sections">
              <section className="assignments-modal-section assignments-create-split">
                <div className="assignments-members-box">
                  <div className="assignments-members-toolbar">
                    <label className="assignments-field assignments-field-grow">
                      <span>أعضاء الفريق ({editMembers.length} محدد)</span>
                      <input
                        value={editMemberSearch}
                        onChange={(e) => setEditMemberSearch(e.target.value)}
                        placeholder="بحث بالاسم أو الدور…"
                      />
                    </label>
                    <div className="assignments-members-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setEditMembers(editBranchEmployees.map((item) => item.membership_id))}
                        disabled={editBranchEmployees.length === 0}
                      >
                        تحديد الكل
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setEditMembers([])}
                        disabled={editMembers.length === 0}
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                  <div className="assignments-member-picker assignments-member-picker-tall">
                    {editBranchEmployees.length === 0 && (
                      <small className="hint-text">لا يوجد موظفون مطابقون للبحث في هذا الفرع.</small>
                    )}
                    {editBranchEmployees.map((item) => (
                      <label key={item.membership_id} className={`assignments-member-row${editMembers.includes(item.membership_id) ? " is-selected" : ""}`}>
                        <input
                          type="checkbox"
                          checked={editMembers.includes(item.membership_id)}
                          onChange={(e) =>
                            setEditMembers((current) =>
                              e.target.checked
                                ? [...current, item.membership_id]
                                : current.filter((id) => id !== item.membership_id)
                            )
                          }
                        />
                        <span className="assignments-member-name">{item.full_name}</span>
                        <span className="assignments-member-role">{formatRoleLabel(item.role)}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <ShiftHoursEditor value={editShiftHours} onChange={setEditShiftHours} />
              </section>

              <section className="assignments-modal-section">
                <StrategyPicker
                  name="edit-strategy"
                  value={editStrategy}
                  onChange={setEditStrategy}
                  warnNoShift={!hasConfiguredShift(editShiftHours)}
                />
              </section>

              {rulesForTeam(editingTeam.id).length > 0 && (
                <section className="assignments-modal-section">
                  <div className="assignments-team-rules-head">
                    <strong>حالة التوزيع الحالية</strong>
                  </div>
                  <div className="assignments-team-rules-list">
                    {rulesForTeam(editingTeam.id).map((item) => (
                      <article key={item.id} className="assignments-team-rule-card">
                        <div className="assignments-team-rule-main">
                          <strong>{formatStrategy(item.strategy)}</strong>
                          <div className="admin-chip-row">
                            <span className="admin-chip">{item.channel_id ? (channelMap.get(item.channel_id) ?? "قناة") : "كل القنوات"}</span>
                            <span className={item.is_active ? "admin-status admin-status-active" : "admin-status admin-status-offline"}>
                              {item.is_active ? "مفعّلة" : "متوقفة"}
                            </span>
                          </div>
                        </div>
                        <div className="admin-actions">
                          <button type="button" className="secondary-button assignments-action-btn" onClick={() => void toggleRule(item)}>
                            {item.is_active ? "إيقاف" : "تفعيل"}
                          </button>
                          <button type="button" className="secondary-button assignments-action-btn assignments-action-danger" onClick={() => void deleteRuleItem(item)}>حذف</button>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <div className="admin-actions" style={{ marginTop: 16 }}>
              <button type="button" className="assignments-primary-btn" disabled={savingTeam || editMembers.length === 0} onClick={() => void saveTeamMembers()}>
                {savingTeam ? "جاري الحفظ…" : "حفظ وتفعيل التوزيع"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
