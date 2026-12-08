import { useCallback, useEffect, useState } from "react";
import i18n from "../../i18n";

export type StatusTone = "green" | "amber" | "blue" | "purple" | "gray" | "red" | "orange" | "slate";

/** Display-only mapping; database status values are never renamed. */
export const STATUS_META: Record<string, { tone: StatusTone; chart: string }> = {
  completed: { tone: "green", chart: "#12a150" },
  completed_with_errors: { tone: "amber", chart: "#e0a100" },
  running: { tone: "blue", chart: "#2f80ed" },
  scheduled: { tone: "purple", chart: "#8b5cf6" },
  draft: { tone: "slate", chart: "#94a3b8" },
  failed: { tone: "red", chart: "#ef4444" },
  paused: { tone: "orange", chart: "#f97316" },
  cancelled: { tone: "gray", chart: "#64748b" }
};

export const RECIPIENT_STATUS_TONE: Record<string, StatusTone> = {
  pending: "slate",
  queued: "slate",
  sending: "blue",
  sent: "purple",
  delivered: "green",
  read: "blue",
  failed: "red",
  skipped: "gray"
};

export const CHART_COLORS = {
  sent: "#7c5cff",
  delivered: "#12a150",
  read: "#2f80ed",
  failed: "#ef4444"
};

export function statusLabel(status: string) {
  return i18n.t(`campaignsUi.status.${status}`, { defaultValue: status });
}

export function recipientStatusLabel(status: string) {
  return i18n.t(`campaignsUi.recipientStatus.${status}`, { defaultValue: status });
}

function locale() {
  return i18n.language === "en" ? "en-GB" : "ar-u-nu-latn";
}

export function formatNumber(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat(locale()).format(value);
}

export function formatRate(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return `${new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(value)}%`;
}

export function formatDate(value: string | null | undefined, timeZone?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(locale(), { year: "numeric", month: "short", day: "2-digit", timeZone }).format(new Date(value));
}

export function formatTime(value: string | null | undefined, timeZone?: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(value));
}

export function formatDateTime(value: string | null | undefined, timeZone?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(locale(), {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone
  }).format(new Date(value));
}

export function formatChartDate(value: string, interval: "day" | "week" | "month") {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (interval === "month") return new Intl.DateTimeFormat(locale(), { month: "short", year: "2-digit" }).format(date);
  return new Intl.DateTimeFormat(locale(), { month: "short", day: "numeric" }).format(date);
}

export function shortId(id: string) {
  return `CMP-${id.slice(0, 8).toUpperCase()}`;
}

export const ALL_COLUMNS = [
  "name",
  "channel",
  "template",
  "recipients",
  "sent",
  "delivered",
  "read",
  "replies",
  "failed",
  "status",
  "created_at",
  "id",
  "scheduled_at",
  "started_at",
  "completed_at",
  "created_by",
  "pending",
  "skipped",
  "delivery_rate",
  "read_rate",
  "reply_rate"
] as const;
export type ColumnId = (typeof ALL_COLUMNS)[number];

export const DEFAULT_VISIBLE: ColumnId[] = [
  "name",
  "channel",
  "template",
  "recipients",
  "sent",
  "delivered",
  "read",
  "replies",
  "failed",
  "status",
  "created_at"
];

export type CampaignPrefs = {
  view: "table" | "calendar";
  analyticsCollapsed: boolean;
  pageSize: number;
  columnOrder: ColumnId[];
  visibleColumns: ColumnId[];
  chartInterval: "day" | "week" | "month";
  calendarMode: "month" | "week" | "day";
};

const DEFAULT_PREFS: CampaignPrefs = {
  view: "table",
  analyticsCollapsed: false,
  pageSize: 25,
  columnOrder: [...ALL_COLUMNS],
  visibleColumns: DEFAULT_VISIBLE,
  chartInterval: "day",
  calendarMode: "month"
};

function sanitize(raw: Partial<CampaignPrefs>): CampaignPrefs {
  const known = new Set<string>(ALL_COLUMNS);
  const order = (raw.columnOrder ?? []).filter((id): id is ColumnId => known.has(id));
  for (const id of ALL_COLUMNS) if (!order.includes(id)) order.push(id);
  const visible = (raw.visibleColumns ?? DEFAULT_VISIBLE).filter((id): id is ColumnId => known.has(id));
  if (!visible.includes("name")) visible.unshift("name");
  return {
    view: raw.view === "calendar" ? "calendar" : "table",
    analyticsCollapsed: Boolean(raw.analyticsCollapsed),
    pageSize: [10, 25, 50, 100].includes(Number(raw.pageSize)) ? Number(raw.pageSize) : 25,
    columnOrder: order,
    visibleColumns: visible,
    chartInterval: raw.chartInterval === "week" || raw.chartInterval === "month" ? raw.chartInterval : "day",
    calendarMode: raw.calendarMode === "week" || raw.calendarMode === "day" ? raw.calendarMode : "month"
  };
}

/** UI layout preferences only (no customer data) persisted per user. */
export function useCampaignPrefs(userId: string | undefined) {
  const storageKey = `watesly.campaigns.prefs.${userId ?? "anon"}`;
  const [prefs, setPrefs] = useState<CampaignPrefs>(DEFAULT_PREFS);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      setPrefs(sanitize(stored ? JSON.parse(stored) : {}));
    } catch {
      setPrefs(DEFAULT_PREFS);
    }
  }, [storageKey]);

  const update = useCallback(
    (patch: Partial<CampaignPrefs>) => {
      setPrefs((current) => {
        const next = sanitize({ ...current, ...patch });
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* storage unavailable */
        }
        return next;
      });
    },
    [storageKey]
  );

  const reset = useCallback(() => update({ columnOrder: [...ALL_COLUMNS], visibleColumns: DEFAULT_VISIBLE }), [update]);

  return { prefs, update, resetColumns: reset };
}

export function useDebouncedValue<T>(value: T, delay = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}
