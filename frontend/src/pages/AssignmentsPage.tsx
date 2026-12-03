import { FormEvent, Fragment, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import {
  type AssignmentRule,
  type AssignmentStrategy,
  type AssignmentTeam,
  type ShiftDayKey,
  type ShiftHours,
  channelsForBranch,
  DEFAULT_SHIFT_HOURS,
  employeesForBranch,
  formatStrategy,
  hasConfiguredShift,
  normalizeShiftHours,
  SHIFT_DAY_KEYS,
  SHIFT_DAY_LABELS,
  STRATEGY_HINTS,
  teamsForBranch
} from "../lib/assignmentHelpers";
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

export default function AssignmentsPage() {
  const client = useQueryClient();
  const [branchFilter, setBranchFilter] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [teamName, setTeamName] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [teamShiftHours, setTeamShiftHours] = useState<ShiftHours>(DEFAULT_SHIFT_HOURS);
  const [teamId, setTeamId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [strategy, setStrategy] = useState<AssignmentStrategy>("shift_least_open");
  const [rulePriority, setRulePriority] = useState(100);
  const [ruleName, setRuleName] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [creatingRule, setCreatingRule] = useState(false);
  const [editingTeam, setEditingTeam] = useState<AssignmentTeam | null>(null);
  const [editMembers, setEditMembers] = useState<string[]>([]);
  const [editMemberSearch, setEditMemberSearch] = useState("");
  const [editShiftHours, setEditShiftHours] = useState<ShiftHours>(DEFAULT_SHIFT_HOURS);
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

  const orgMap = useMemo(
    () => new Map((organizations.data ?? []).map((item) => [item.id, item.name])),
    [organizations.data]
  );
  const teamMap = useMemo(
    () => new Map((teams.data ?? []).map((item) => [item.id, item.name])),
    [teams.data]
  );
  const channelMap = useMemo(
    () => new Map((channels.data ?? []).map((item) => [item.id, item.name])),
    [channels.data]
  );
  const employeeMap = useMemo(
    () => new Map((employees.data ?? []).map((item) => [item.membership_id, item])),
    [employees.data]
  );

  const visibleTeams = useMemo(
    () => teamsForBranch(teams.data ?? [], branchFilter),
    [teams.data, branchFilter]
  );
  const visibleRules = useMemo(() => {
    const rows = rules.data ?? [];
    if (!branchFilter) return rows;
    return rows.filter((item) => item.organization_id === branchFilter);
  }, [rules.data, branchFilter]);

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
  const ruleTeams = useMemo(() => {
    const all = teams.data ?? [];
    if (branchFilter) return teamsForBranch(all, branchFilter);
    return all;
  }, [teams.data, branchFilter]);
  const selectedTeam = useMemo(
    () => (teams.data ?? []).find((item) => item.id === teamId) ?? null,
    [teams.data, teamId]
  );
  const ruleTeamOrgId = selectedTeam?.organization_id ?? "";
  const setupReady = useMemo(() => {
    const activeRules = (rules.data ?? []).filter((item) => item.is_active).length;
    const teamCount = (teams.data ?? []).length;
    return teamCount > 0 && activeRules > 0;
  }, [rules.data, teams.data]);
  const duplicateRule = useMemo(() => {
    if (!teamId) return false;
    return (rules.data ?? []).some(
      (item) =>
        item.is_active &&
        item.team_id === teamId &&
        (item.channel_id ?? "") === (channelId || "")
    );
  }, [rules.data, teamId, channelId]);

  const stats = useMemo(() => ({
    teams: visibleTeams.length,
    rules: visibleRules.filter((item) => item.is_active).length,
    members: visibleTeams.reduce((sum, item) => sum + item.membership_ids.length, 0)
  }), [visibleTeams, visibleRules]);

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
      setTeamName("");
      setSelectedMembers([]);
      setMemberSearch("");
      setTeamShiftHours(DEFAULT_SHIFT_HOURS);
      setTeamId(response.data.id);
      setOrganizationId(response.data.organization_id);
      await client.invalidateQueries({ queryKey: ["assignment-teams"] });
      toastStore.getState().show("تم إنشاء الفريق مع الدوام. أكمل الخطوة 2 لتفعيل التوزيع.", "success");
    } catch {
      toastStore.getState().show("تعذر إنشاء الفريق. تأكد أن الأعضاء من نفس الفرع.", "error");
    } finally {
      setCreatingTeam(false);
    }
  }

  async function createRule(event: FormEvent) {
    event.preventDefault();
    const team = selectedTeam;
    if (!team || team.membership_ids.length === 0) {
      toastStore.getState().show("اختر فريقاً يحتوي على موظف واحد على الأقل.", "error");
      return;
    }
    if (duplicateRule) {
      toastStore.getState().show("توجد قاعدة نشطة مماثلة لهذا الفريق والقناة.", "error");
      return;
    }
    setCreatingRule(true);
    try {
      await api.post("/assignments/rules", {
        organization_id: team.organization_id,
        channel_id: channelId || null,
        team_id: teamId,
        name: ruleName.trim() || `توزيع ${team.name}`,
        strategy,
        priority: rulePriority,
        is_active: true
      });
      setRuleName("");
      setChannelId("");
      await client.invalidateQueries({ queryKey: ["assignment-rules"] });
      toastStore.getState().show("تم تفعيل قاعدة التوزيع — المحادثات الجديدة ستُوزَّع تلقائياً.", "success");
    } catch {
      toastStore.getState().show("تعذر حفظ القاعدة.", "error");
    } finally {
      setCreatingRule(false);
    }
  }

  function selectAllMembers() {
    setSelectedMembers(filteredBranchEmployees.map((item) => item.membership_id));
  }

  function clearMembers() {
    setSelectedMembers([]);
  }

  function rulesForTeam(teamIdValue: string): AssignmentRule[] {
    return (rules.data ?? []).filter((item) => item.team_id === teamIdValue);
  }

  function openTeamEditor(team: AssignmentTeam) {
    setEditingTeam(team);
    setEditMembers([...team.membership_ids]);
    setEditMemberSearch("");
    setEditShiftHours(
      hasConfiguredShift(team.shift_hours_json)
        ? normalizeShiftHours(team.shift_hours_json)
        : DEFAULT_SHIFT_HOURS
    );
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
      await api.patch(`/assignments/teams/${editingTeam.id}`, {
        membership_ids: editMembers,
        shift_hours_json: editShiftHours
      });
      await client.invalidateQueries({ queryKey: ["assignment-teams"] });
      setEditingTeam(null);
      toastStore.getState().show("تم تحديث الفريق والدوام.", "success");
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
    const orgId = branchFilter || organizationId;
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

  return (
    <main className="page assignments-page">
      <header className="page-header assignments-hero">
        <div>
          <span className="assignments-eyebrow">إدارة التشغيل</span>
          <h1>الفرق والتوزيع</h1>
          <p>أنشئ فرق التوزيع لكل فرع، وحدّد كيف تُوزَّع المحادثات الواردة تلقائياً على الموظفين.</p>
        </div>
      </header>

      <section className="admin-stats-row admin-stats-row-brand">
        <article className="admin-stat-card admin-stat-card-brand"><span>الفرع الحالي</span><strong>{branchFilter ? orgMap.get(branchFilter) ?? "—" : "لم يُختر"}</strong></article>
        <article className="admin-stat-card admin-stat-card-brand"><span>بانتظار التعيين</span><strong>{supervisor.isLoading ? "…" : supervisor.data?.waiting_conversations ?? 0}</strong></article>
        <article className="admin-stat-card admin-stat-card-brand"><span>فرق التوزيع</span><strong>{stats.teams}</strong></article>
        <article className="admin-stat-card admin-stat-card-brand"><span>قواعد نشطة</span><strong>{stats.rules}</strong></article>
      </section>

      {!branchFilter && (
        <p className="hint-text">اختر الفرع أولاً لعرض الفرق والقواعد لهذا الفرع.</p>
      )}
      {branchFilter && visibleTeams.length === 0 && (
        <div className="card assignments-empty-cta">
          <strong>لا توجد فرق في هذا الفرع</strong>
          <p className="hint-text">هذا مختلف عن «لم يُختر الفرع» — الفرع محدد لكن بلا فرق بعد.</p>
          <button type="button" className="whatsapp-button" onClick={() => setOrganizationId(branchFilter)}>
            إنشاء أول فريق
          </button>
        </div>
      )}

      <section className="card assignments-simulate-card">
        <h2 className="section-title-sm">اختبر التوزيع</h2>
        <p className="hint-text">محاكاة فقط — لا تُعيَّن محادثة حقيقية. النتيجة تطابق منطق التوزيع الفعلي عند تطابق الظروف.</p>
        <div className="assignments-sim-grid">
          <label className="field-label">
            <span>القناة</span>
            <select value={simChannelId} onChange={(e) => setSimChannelId(e.target.value)}>
              <option value="">أي قناة / عامة</option>
              {channelsForBranch(channels.data ?? [], branchFilter || organizationId).map((item) => (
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

      <section className="supervisor-strip" aria-label="ملخص المشرف">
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

      <section className="card assignments-filter-card">
        <div className="assignments-filter-bar">
          <div>
            <strong>تصفية حسب الفرع</strong>
            <small>اعرض فرق وقواعد فرع محدد</small>
          </div>
          <select
            value={branchFilter}
            onChange={(e) => {
              const value = e.target.value;
              setBranchFilter(value);
              if (value) setOrganizationId(value);
            }}
          >
            <option value="">كل الأفرع</option>
            {(organizations.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </div>
      </section>

      <section className={`assignments-setup-banner ${setupReady ? "ready" : "pending"}`}>
        <div>
          <strong>{setupReady ? "التوزيع التلقائي يعمل" : "لتشغيل التوزيع بانتظام"}</strong>
          <small>
            {setupReady
              ? "يوجد فريق وقاعدة نشطة — المحادثات الجديدة تُوزَّع تلقائياً."
              : "① أنشئ فريقاً بموظفي الفرع → ② فعّل قاعدة توزيع نشطة."}
          </small>
        </div>
        <span className="assignments-setup-status">{setupReady ? "جاهز" : "يتطلب إعداد"}</span>
      </section>

      <section className="assignments-forms-grid">
        <article className="card form-card admin-form-card assignments-form-card">
          <div className="assignments-form-head">
            <div>
              <h2>إنشاء فريق توزيع</h2>
              <small>الخطوة 1 — تحديد من يستقبل المحادثات</small>
            </div>
            <span className="assignments-form-step">1</span>
          </div>
          <form className="assignments-setup-form" onSubmit={createTeam}>
            <div className="assignments-field-grid">
              <label className="assignments-field">
                <span>الفرع</span>
                <select
                  value={organizationId}
                  onChange={(e) => {
                    setOrganizationId(e.target.value);
                    setSelectedMembers([]);
                    setMemberSearch("");
                  }}
                  required
                >
                  <option value="">اختر الفرع</option>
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
              <div className="assignments-member-picker">
                {!organizationId && <small className="hint-text">اختر الفرع أولاً لعرض الموظفين.</small>}
                {organizationId && filteredBranchEmployees.length === 0 && (
                  <small className="hint-text">لا يوجد موظفون نشطون في هذا الفرع.</small>
                )}
                {filteredBranchEmployees.map((item) => (
                  <label key={item.membership_id} className="assignments-member-row">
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

            <button
              className="assignments-primary-btn assignments-form-submit"
              type="submit"
              disabled={creatingTeam || !organizationId || !teamName.trim() || selectedMembers.length === 0}
            >
              {creatingTeam ? "جاري الإنشاء…" : "إنشاء الفريق"}
            </button>
          </form>
        </article>

        <article className={`card form-card admin-form-card assignments-form-card ${ruleTeams.length === 0 ? "assignments-form-disabled" : ""}`}>
          <div className="assignments-form-head">
            <div>
              <h2>قاعدة توزيع تلقائي</h2>
              <small>الخطوة 2 — تفعيل التوزيع على المحادثات الجديدة</small>
            </div>
            <span className="assignments-form-step">2</span>
          </div>
          {ruleTeams.length === 0 ? (
            <p className="hint-text assignments-form-blocked">أنشئ فريقاً في الخطوة 1 أولاً.</p>
          ) : (
            <form className="assignments-setup-form" onSubmit={createRule}>
              <div className="assignments-field-grid">
                <label className="assignments-field">
                  <span>فريق التوزيع</span>
                  <select
                    value={teamId}
                    onChange={(e) => {
                      setTeamId(e.target.value);
                      setChannelId("");
                    }}
                    required
                  >
                    <option value="">اختر الفريق</option>
                    {ruleTeams.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {orgMap.get(item.organization_id)} · {item.membership_ids.length} عضو
                      </option>
                    ))}
                  </select>
                </label>
                <label className="assignments-field">
                  <span>قناة WhatsApp</span>
                  <select value={channelId} onChange={(e) => setChannelId(e.target.value)} disabled={!teamId}>
                    <option value="">كل قنوات الفرع</option>
                    {channelsForBranch(channels.data ?? [], ruleTeamOrgId).map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="assignments-field">
                <span>اسم القاعدة (اختياري)</span>
                <input
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder={selectedTeam ? `توزيع ${selectedTeam.name}` : "اسم القاعدة"}
                  disabled={!teamId}
                />
              </label>

              <div className="assignments-strategy-grid">
                {(["shift_least_open", "least_open", "round_robin"] as AssignmentStrategy[]).map((item) => (
                  <label key={item} className={`assignments-strategy-card ${strategy === item ? "active" : ""}`}>
                    <input
                      type="radio"
                      name="strategy"
                      value={item}
                      checked={strategy === item}
                      onChange={() => setStrategy(item)}
                      disabled={!teamId}
                    />
                    <strong>{formatStrategy(item)}</strong>
                    <small>{STRATEGY_HINTS[item]}</small>
                  </label>
                ))}
              </div>
              {strategy === "shift_least_open" && selectedTeam && !hasConfiguredShift(selectedTeam.shift_hours_json) && (
                <p className="assignments-form-warning">
                  هذا الفريق بلا دوام محفوظ — عدّل الفريق وأضف دواماً، وإلا سيُعامل الجميع كمتاحين.
                </p>
              )}

              <label className="assignments-field assignments-field-inline">
                <span>الأولوية</span>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={rulePriority}
                  onChange={(e) => setRulePriority(Number(e.target.value))}
                  disabled={!teamId}
                />
                <small className="hint-text">رقم أقل = يُطبَّق أولاً عند وجود أكثر من قاعدة</small>
              </label>

              {duplicateRule && (
                <p className="assignments-form-warning">توجد قاعدة نشطة مماثلة — أوقفها أو غيّر القناة قبل الحفظ.</p>
              )}
              {selectedTeam && selectedTeam.membership_ids.length === 0 && (
                <p className="assignments-form-warning">الفريق المختار بلا أعضاء — أضف موظفين من جدول الفرق.</p>
              )}

              <button
                className="assignments-primary-btn assignments-form-submit"
                type="submit"
                disabled={
                  creatingRule ||
                  !teamId ||
                  duplicateRule ||
                  !selectedTeam ||
                  selectedTeam.membership_ids.length === 0
                }
              >
                {creatingRule ? "جاري التفعيل…" : "تفعيل قاعدة التوزيع"}
              </button>
            </form>
          )}
        </article>
      </section>

      <section className="card admin-table-card assignments-table-card">
        <div className="admin-table-header assignments-table-title">
          <div>
            <h2>فرق وقواعد التوزيع</h2>
            <small>
              {visibleTeams.length} فريق · {visibleRules.filter((r) => r.is_active).length} قاعدة نشطة
            </small>
          </div>
        </div>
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
                <tr><td colSpan={6} className="admin-table-empty">لا توجد فرق. أنشئ فريقاً من النموذج أعلاه.</td></tr>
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
                            : `${activeCount} نشطة / ${teamRules.length}`}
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
                              <strong>قواعد فريق {team.name}</strong>
                              <button
                                type="button"
                                className="secondary-button assignments-action-btn"
                                onClick={() => {
                                  setTeamId(team.id);
                                  setOrganizationId(team.organization_id);
                                  window.scrollTo({ top: 0, behavior: "smooth" });
                                }}
                              >
                                + إضافة قاعدة
                              </button>
                            </div>
                            {teamRules.length === 0 ? (
                              <p className="hint-text">لا توجد قواعد لهذا الفريق بعد. أضف قاعدة من الخطوة 2 أو الزر أعلاه.</p>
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
                                          {item.is_active ? "نشطة" : "متوقفة"}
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
              <section className="assignments-modal-section">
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
                  <div className="assignments-member-picker">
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
              </section>

              <section className="assignments-modal-section">
                <ShiftHoursEditor value={editShiftHours} onChange={setEditShiftHours} />
              </section>

              <section className="assignments-modal-section">
                <div className="assignments-team-rules-head">
                  <strong>قواعد هذا الفريق</strong>
                  <button
                    type="button"
                    className="secondary-button assignments-action-btn"
                    onClick={() => {
                      setTeamId(editingTeam.id);
                      setOrganizationId(editingTeam.organization_id);
                      setEditingTeam(null);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    + إضافة قاعدة
                  </button>
                </div>
                {rulesForTeam(editingTeam.id).length === 0 ? (
                  <p className="hint-text">لا توجد قواعد بعد لهذا الفريق.</p>
                ) : (
                  <div className="assignments-team-rules-list">
                    {rulesForTeam(editingTeam.id).map((item) => (
                      <article key={item.id} className="assignments-team-rule-card">
                        <div className="assignments-team-rule-main">
                          <strong>{item.name}</strong>
                          <div className="admin-chip-row">
                            <span className="admin-chip">{item.channel_id ? (channelMap.get(item.channel_id) ?? "قناة") : "كل القنوات"}</span>
                            <span className="admin-chip admin-chip-whatsapp">{formatStrategy(item.strategy)}</span>
                            <span className="assignments-priority-badge">أولوية {item.priority}</span>
                            <span className={item.is_active ? "admin-status admin-status-active" : "admin-status admin-status-offline"}>
                              {item.is_active ? "نشطة" : "متوقفة"}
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
              </section>
            </div>

            <div className="admin-actions" style={{ marginTop: 16 }}>
              <button type="button" className="assignments-primary-btn" disabled={savingTeam || editMembers.length === 0} onClick={() => void saveTeamMembers()}>
                {savingTeam ? "جاري الحفظ…" : "حفظ الأعضاء والدوام"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
