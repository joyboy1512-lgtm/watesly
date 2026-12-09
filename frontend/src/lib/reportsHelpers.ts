import { api } from "./api";
import { changeClass, formatChange } from "./analyticsHelpers";

export type ReportTabId = "overview" | "conversations" | "agents" | "teams" | "campaigns" | "contacts" | "channels" | "sales" | "ai";

export type ReportViewId =
  | "overview"
  | "status"
  | "engagement"
  | "performance"
  | "audit"
  | "teams"
  | "results"
  | "roi"
  | "customers"
  | "inactivity"
  | "names"
  | "compliance"
  | "channels"
  | "sales"
  | "ai"
  | "automations"
  | "quickReplies"
  | "knowledge"
  | "catalog";

/** How a view reads the shared period: date range, rolling `days`, or not at all. */
export type PeriodMode = "range" | "rolling" | "none";

export type ExportTarget = { labelKey: string; path: string; usesDays: boolean };

export type ReportView = {
  id: ReportViewId;
  period: PeriodMode;
  maxDays?: number;
  exports: ExportTarget[];
};

export type ReportTab = {
  id: ReportTabId;
  icon: "report" | "reply" | "user" | "users" | "megaphone" | "flag" | "send" | "cart" | "layers";
  permission?: string;
  views: ReportView[];
};

const current = (path: string, usesDays: boolean): ExportTarget => ({ labelKey: "reportsUi.export.current", path, usesDays });

export const REPORT_TABS: ReportTab[] = [
  {
    id: "overview",
    icon: "report",
    views: [
      {
        id: "overview",
        period: "rolling",
        exports: [
          { labelKey: "reportsUi.export.overview", path: "/reports/overview/export", usesDays: true },
          { labelKey: "reportsUi.export.executive", path: "/reports/executive/export", usesDays: true }
        ]
      }
    ]
  },
  {
    id: "conversations",
    icon: "reply",
    views: [
      { id: "status", period: "rolling", exports: [current("/reports/conversations/export", true)] },
      { id: "engagement", period: "rolling", exports: [current("/reports/engagement/export", true)] }
    ]
  },
  {
    id: "agents",
    icon: "user",
    views: [
      { id: "performance", period: "rolling", exports: [current("/reports/team/export", true)] },
      { id: "audit", period: "rolling", exports: [current("/reports/audit/export", true)] }
    ]
  },
  { id: "teams", icon: "users", permission: "conversations.view", views: [{ id: "teams", period: "rolling", exports: [] }] },
  {
    id: "campaigns",
    icon: "megaphone",
    views: [
      { id: "results", period: "range", exports: [] },
      {
        id: "roi",
        period: "rolling",
        exports: [
          current("/reports/roi/export", true),
          { labelKey: "reportsUi.export.legacyCampaigns", path: "/reports/campaigns/export", usesDays: true }
        ]
      }
    ]
  },
  {
    id: "contacts",
    icon: "users",
    views: [
      { id: "customers", period: "rolling", exports: [current("/reports/customers/export", true)] },
      { id: "inactivity", period: "rolling", exports: [current("/reports/inactivity/export", true)] },
      { id: "names", period: "none", exports: [current("/reports/names/export", false)] },
      { id: "compliance", period: "none", exports: [current("/reports/compliance/export", false)] }
    ]
  },
  { id: "channels", icon: "send", views: [{ id: "channels", period: "rolling", exports: [current("/reports/whatsapp/export", false)] }] },
  { id: "sales", icon: "cart", views: [{ id: "sales", period: "none", exports: [current("/platform/crm/deals/export", false)] }] },
  {
    id: "ai",
    icon: "layers",
    views: [
      { id: "ai", period: "range", exports: [] },
      { id: "automations", period: "rolling", exports: [current("/reports/automations/export", true)] },
      { id: "quickReplies", period: "none", exports: [current("/reports/quick-replies/export", false)] },
      { id: "knowledge", period: "none", exports: [current("/reports/knowledge/export", false)] },
      { id: "catalog", period: "none", exports: [current("/reports/catalog/export", false)] }
    ]
  }
];

/** Old `?tab=` ids keep working and open the report they used to show. */
export const LEGACY_TABS: Record<string, { tab: ReportTabId; view: ReportViewId }> = {
  executive: { tab: "overview", view: "overview" },
  overview: { tab: "overview", view: "overview" },
  customers: { tab: "contacts", view: "customers" },
  compliance: { tab: "contacts", view: "compliance" },
  names: { tab: "contacts", view: "names" },
  engagement: { tab: "conversations", view: "engagement" },
  inactivity: { tab: "contacts", view: "inactivity" },
  campaigns: { tab: "campaigns", view: "results" },
  roi: { tab: "campaigns", view: "roi" },
  conversations: { tab: "conversations", view: "status" },
  team: { tab: "agents", view: "performance" },
  "quick-replies": { tab: "ai", view: "quickReplies" },
  automations: { tab: "ai", view: "automations" },
  whatsapp: { tab: "channels", view: "channels" },
  catalog: { tab: "ai", view: "catalog" },
  knowledge: { tab: "ai", view: "knowledge" },
  crm: { tab: "sales", view: "sales" },
  audit: { tab: "agents", view: "audit" }
};

export function findTab(id: string | null | undefined): ReportTab | undefined {
  return REPORT_TABS.find((tab) => tab.id === id);
}

export function resolveLocation(tabParam: string | null, viewParam: string | null): { tab: ReportTabId; view: ReportViewId } | null {
  const tab = findTab(tabParam);
  if (tab) {
    const view = tab.views.find((item) => item.id === viewParam) ?? tab.views[0];
    return { tab: tab.id, view: view.id };
  }
  if (tabParam && LEGACY_TABS[tabParam]) return LEGACY_TABS[tabParam];
  return null;
}

export type PeriodPreset = "today" | "yesterday" | "last7" | "last30" | "last90" | "thisMonth" | "lastMonth" | "custom";

export const RANGE_PRESETS: PeriodPreset[] = ["today", "yesterday", "last7", "last30", "last90", "thisMonth", "lastMonth", "custom"];
export const ROLLING_PRESETS: PeriodPreset[] = ["today", "last7", "last30", "last90"];
const ROLLING_DAYS: Partial<Record<PeriodPreset, number>> = { today: 1, last7: 7, last30: 30, last90: 90 };

export type ReportFilters = {
  preset: PeriodPreset;
  dateFrom: string;
  dateTo: string;
  compare: boolean;
  channelId: string;
  teamId: string;
  memberId: string;
  campaignStatus: string;
  campaignSearch: string;
};

export const DEFAULT_REPORT_FILTERS: ReportFilters = {
  preset: "last30",
  dateFrom: "",
  dateTo: "",
  compare: false,
  channelId: "",
  teamId: "",
  memberId: "",
  campaignStatus: "",
  campaignSearch: ""
};

/** Rolling `days` sent to the existing reports API; unsupported presets fall back to 30 days. */
export function rollingDays(preset: PeriodPreset, maxDays = 365): { days: number; supported: boolean } {
  const days = ROLLING_DAYS[preset];
  if (days == null) return { days: Math.min(30, maxDays), supported: false };
  return { days: Math.min(days, maxDays), supported: days <= maxDays };
}

export function rollingPresetForDays(days: number): PeriodPreset {
  if (days <= 1) return "today";
  if (days <= 7) return "last7";
  if (days <= 30) return "last30";
  return "last90";
}

function isoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseIso(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function todayIn(timeZone?: string): Date {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return parseIso(parts);
  } catch {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
}

/** Calendar range in the workspace time zone, matching the Campaigns page presets. */
export function resolveRange(filters: ReportFilters, timeZone?: string): { from: string | null; to: string | null } {
  const today = todayIn(timeZone);
  const shift = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  switch (filters.preset) {
    case "today":
      return { from: isoDate(today), to: isoDate(today) };
    case "yesterday":
      return { from: isoDate(shift(-1)), to: isoDate(shift(-1)) };
    case "last7":
      return { from: isoDate(shift(-6)), to: isoDate(today) };
    case "last30":
      return { from: isoDate(shift(-29)), to: isoDate(today) };
    case "last90":
      return { from: isoDate(shift(-89)), to: isoDate(today) };
    case "thisMonth":
      return { from: isoDate(new Date(today.getFullYear(), today.getMonth(), 1)), to: isoDate(today) };
    case "lastMonth":
      return {
        from: isoDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        to: isoDate(new Date(today.getFullYear(), today.getMonth(), 0))
      };
    case "custom":
      return { from: filters.dateFrom || null, to: filters.dateTo || null };
  }
}

/** The equally long range right before `range`, used for period comparison. */
export function previousRange(range: { from: string | null; to: string | null }): { from: string; to: string } | null {
  if (!range.from || !range.to) return null;
  const from = parseIso(range.from);
  const to = parseIso(range.to);
  const length = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (length <= 0) return null;
  const prevTo = new Date(from.getFullYear(), from.getMonth(), from.getDate() - 1);
  const prevFrom = new Date(prevTo.getFullYear(), prevTo.getMonth(), prevTo.getDate() - (length - 1));
  return { from: isoDate(prevFrom), to: isoDate(prevTo) };
}

export function percentChange(currentValue: number | null | undefined, previousValue: number | null | undefined): number | null {
  if (currentValue == null || previousValue == null) return null;
  if (previousValue === 0) return currentValue === 0 ? 0 : null;
  return Math.round(((currentValue - previousValue) / previousValue) * 1000) / 10;
}

export type ContactRow = {
  id: string;
  display_name: string | null;
  phone: string;
  email: string | null;
  country_code?: string | null;
  created_at: string | null;
  last_message_at?: string | null;
  waiting_minutes?: number | null;
  status?: string | null;
  conversation_id?: string;
  inactive_days?: number;
};

export async function downloadReport(path: string, filename: string, format: "xlsx" | "csv", days?: number) {
  const sep = path.includes("?") ? "&" : "?";
  const daysParam = days != null ? `&days=${days}` : "";
  const response = await api.get(`${path}${sep}format=${format}${daysParam}`, { responseType: "arraybuffer" });
  const mime =
    format === "xlsx"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv;charset=utf-8";
  const blob = new Blob([response.data], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export { changeClass, formatChange };

const LOCATION_KEY = "reports:last-tab";
const FILTERS_KEY = "reports:filters";

export function loadSavedLocation(): { tab: ReportTabId; view: ReportViewId } | null {
  try {
    const raw = localStorage.getItem(LOCATION_KEY);
    if (!raw) return null;
    const [tab, view] = raw.split(":");
    return resolveLocation(tab, view ?? null);
  } catch {
    return null;
  }
}

export function saveLocation(tab: ReportTabId, view: ReportViewId) {
  try {
    localStorage.setItem(LOCATION_KEY, `${tab}:${view}`);
  } catch {
    /* storage unavailable */
  }
}

export function loadSavedFilters(): ReportFilters {
  try {
    const raw = localStorage.getItem(FILTERS_KEY);
    if (!raw) return DEFAULT_REPORT_FILTERS;
    const parsed = JSON.parse(raw) as Partial<ReportFilters>;
    const preset = RANGE_PRESETS.includes(parsed.preset as PeriodPreset) ? (parsed.preset as PeriodPreset) : DEFAULT_REPORT_FILTERS.preset;
    return { ...DEFAULT_REPORT_FILTERS, ...parsed, preset };
  } catch {
    return DEFAULT_REPORT_FILTERS;
  }
}

export function saveFilters(filters: ReportFilters) {
  try {
    localStorage.setItem(FILTERS_KEY, JSON.stringify(filters));
  } catch {
    /* storage unavailable */
  }
}
