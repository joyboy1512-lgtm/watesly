export type AssignmentStrategy = "round_robin" | "least_open" | "shift_least_open";

export type ShiftDayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type ShiftHours = {
  timezone: string;
  days: Partial<Record<ShiftDayKey, [string, string] | null>>;
};

export type AssignmentTeam = {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  membership_ids: string[];
  shift_hours_json?: ShiftHours | Record<string, unknown>;
  member_shifts?: Record<string, ShiftHours | Record<string, unknown>>;
};

export type AssignmentRule = {
  id: string;
  organization_id: string;
  channel_id: string | null;
  team_id: string;
  name: string;
  strategy: AssignmentStrategy;
  priority: number;
  is_active: boolean;
};

export const SHIFT_DAY_LABELS: Record<ShiftDayKey, string> = {
  mon: "الإثنين",
  tue: "الثلاثاء",
  wed: "الأربعاء",
  thu: "الخميس",
  fri: "الجمعة",
  sat: "السبت",
  sun: "الأحد"
};

export const SHIFT_DAY_KEYS: ShiftDayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export const DEFAULT_SHIFT_HOURS: ShiftHours = {
  timezone: "Asia/Kuwait",
  days: {
    mon: ["09:00", "18:00"],
    tue: ["09:00", "18:00"],
    wed: ["09:00", "18:00"],
    thu: ["09:00", "18:00"],
    fri: ["09:00", "18:00"],
    sat: null,
    sun: null
  }
};

export const STRATEGY_LABELS: Record<AssignmentStrategy, string> = {
  round_robin: "توزيع بالتناوب",
  least_open: "الأقل محادثات مفتوحة",
  shift_least_open: "الدوام ثم الأقل حملاً"
};

export const STRATEGY_HINTS: Record<AssignmentStrategy, string> = {
  round_robin: "يوزّع المحادثات بالدور على أعضاء الفريق بالتساوي.",
  least_open: "يُرسل المحادثة للموظف الأقل حملاً ضمن نفس الفرع.",
  shift_least_open: "يختار فقط من هم داخل الدوام الآن، ثم الأقل محادثات مفتوحة بينهم."
};

export function formatStrategy(strategy: string): string {
  return STRATEGY_LABELS[strategy as AssignmentStrategy] ?? strategy;
}

export function normalizeShiftHours(input?: ShiftHours | Record<string, unknown> | null): ShiftHours {
  const source = (input && typeof input === "object" ? input : {}) as ShiftHours;
  const daysIn = (source.days && typeof source.days === "object" ? source.days : {}) as ShiftHours["days"];
  const days: ShiftHours["days"] = {};
  for (const key of SHIFT_DAY_KEYS) {
    const raw = daysIn?.[key];
    if (Array.isArray(raw) && raw.length >= 2) {
      days[key] = [String(raw[0]).slice(0, 5), String(raw[1]).slice(0, 5)];
    } else {
      days[key] = null;
    }
  }
  return {
    timezone: String(source.timezone || DEFAULT_SHIFT_HOURS.timezone),
    days
  };
}

export function hasConfiguredShift(input?: ShiftHours | Record<string, unknown> | null): boolean {
  const normalized = normalizeShiftHours(input);
  return SHIFT_DAY_KEYS.some((key) => Array.isArray(normalized.days[key]));
}

export function employeesForBranch<T extends { membership_id: string; status: string; organization_ids?: string[] }>(
  employees: T[],
  organizationId: string
): T[] {
  if (!organizationId) return [];
  return employees.filter(
    (item) => item.status === "active" && (item.organization_ids ?? []).includes(organizationId)
  );
}

export function channelsForBranch<T extends { id: string; organization_id: string }>(
  channels: T[],
  organizationId: string
): T[] {
  if (!organizationId) return channels;
  return channels.filter((item) => item.organization_id === organizationId);
}

export function teamsForBranch(teams: AssignmentTeam[], organizationId: string): AssignmentTeam[] {
  if (!organizationId) return teams;
  return teams.filter((item) => item.organization_id === organizationId);
}

/** Deep-link to inbox assignment queue matching GET /assignments/waiting-summary. */
export function buildWaitingAssignmentInboxHref(organizationId?: string | null): string {
  const params = new URLSearchParams({
    filter: "all",
    inbox_scope: "unassigned",
    open_only: "1"
  });
  if (organizationId) params.set("organization_id", organizationId);
  return `/inbox?${params.toString()}`;
}

export function waitingAssignmentScopeLabel(
  organizationId: string,
  organizationName?: string | null
): string {
  if (organizationId && organizationName) {
    return `بانتظار التعيين في فرع ${organizationName}`;
  }
  if (organizationId) {
    return "بانتظار التعيين في الفرع المحدد";
  }
  return "بانتظار التعيين في كل الفروع";
}
