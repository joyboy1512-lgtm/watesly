import { api } from "../../lib/api";

export const CAMPAIGN_STATUSES = [
  "running",
  "scheduled",
  "completed",
  "completed_with_errors",
  "draft",
  "failed",
  "paused",
  "cancelled"
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export type ArchiveScope = "active" | "archived" | "all";
export type DatePreset = "all" | "today" | "yesterday" | "last7" | "last30" | "thisMonth" | "lastMonth" | "custom";
export type ChartInterval = "day" | "week" | "month";
export type SortField =
  | "created_at"
  | "name"
  | "status"
  | "scheduled_at"
  | "started_at"
  | "completed_at"
  | "recipients"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

export type CampaignMetrics = {
  recipients: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  skipped: number;
  pending: number;
  replied: number | null;
  delivery_rate: number | null;
  read_rate: number | null;
  reply_rate: number | null;
  reply_available: boolean;
};

export type CampaignChannel = {
  id: string | null;
  name: string | null;
  type: string;
  display_phone_number: string | null;
  verified_name: string | null;
};

export type CampaignRow = {
  id: string;
  name: string;
  status: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  approved_at: string | null;
  paused_at: string | null;
  requires_approval: boolean;
  organization_id: string;
  whatsapp_account_id: string;
  template_id: string;
  parent_campaign_id: string | null;
  follow_up_type: string | null;
  include_opt_out_option: boolean;
  channel: CampaignChannel;
  template: { name: string | null; language: string | null };
  created_by_user_id: string | null;
  created_by_name: string | null;
  metrics: CampaignMetrics;
};

export type CampaignFilterOptions = {
  creators: { id: string; name: string }[];
  templates: { id: string; name: string; language: string | null }[];
};

export type CampaignDetails = CampaignRow & {
  approved_by_name: string | null;
  cancelled_reason: string | null;
  max_recipients: number;
  last_heartbeat_at: string | null;
  parent_campaign: { id: string; name: string } | null;
  unique_contacts: number;
  progress: { processed: number; total: number; percent: number | null };
  generated_at: string;
};

export type CampaignSummary = CampaignMetrics & {
  campaigns: number;
  unique_contacts: number;
  unique_delivered_contacts: number;
  status_counts: Record<string, number>;
  status_counts_total: number;
  timezone: string;
  generated_at: string;
};

export type PerformancePoint = { date: string; sent: number; delivered: number; read: number; failed: number };
export type PerformanceSeries = {
  interval: ChartInterval;
  basis: "sending_date";
  timezone: string;
  date_from: string;
  date_to: string;
  points: PerformancePoint[];
};

export type CampaignPage = {
  items: CampaignRow[];
  total: number;
  page: number;
  page_size: number;
  has_running: boolean;
  generated_at: string;
};

export type RecipientFilter = "all" | "sent" | "delivered" | "read" | "failed" | "skipped" | "pending" | "unknown";
export type RecipientRow = {
  recipient_id: string;
  contact_id: string;
  display_name: string | null;
  phone: string;
  status: string;
  attempted_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  replied_at: null;
  error_message: string | null;
  error_code: string | null;
  message_id: string | null;
  conversation_id: string | null;
  has_message_snapshot: boolean;
};
export type RecipientPage = {
  items: RecipientRow[];
  total: number;
  page: number;
  page_size: number;
  filter_counts: Record<RecipientFilter, number>;
};

export type RenderedMessage = {
  header: { format: string; text: string | null; media?: { type: string; link: string | null; filename: string | null } | null } | null;
  body: string | null;
  footer: string | null;
  buttons: { type: string; text: string | null; url: string | null; phone_number: string | null }[];
};
export type MessagePreview = {
  source: "sent_message" | "sent_message_text_only" | "current_template" | "unavailable";
  is_historical: boolean;
  is_sample: boolean;
  recipient: { recipient_id: string; display_name: string | null; phone: string; status: string } | null;
  template_name?: string | null;
  language?: string | null;
  sent_at?: string | null;
  message_status?: string | null;
  rendered: RenderedMessage | null;
};

export type ActivityEvent = {
  type: string;
  at: string | null;
  actor: string | null;
  actor_kind: "user" | "system";
  description?: string | null;
  source: string;
  meta?: Record<string, unknown> | null;
  reason_key?: string;
  explanation?: string;
  error_code?: string | null;
  error_message?: string | null;
  count?: number;
};

export type CalendarEvent = {
  id: string;
  name: string;
  status: string;
  at: string;
  basis: "started_at" | "scheduled_at";
  channel: CampaignChannel;
  template: { name: string | null; language: string | null };
  metrics: CampaignMetrics;
};

export type CampaignFilterState = {
  search: string;
  statuses: string[];
  whatsappAccountIds: string[];
  templateIds: string[];
  createdByUserId: string;
  campaignId: string;
  errorText: string;
  datePreset: DatePreset;
  dateFrom: string;
  dateTo: string;
  archive: ArchiveScope;
};

export const DEFAULT_FILTERS: CampaignFilterState = {
  search: "",
  statuses: [],
  whatsappAccountIds: [],
  templateIds: [],
  createdByUserId: "",
  campaignId: "",
  errorText: "",
  datePreset: "last30",
  dateFrom: "",
  dateTo: "",
  archive: "active"
};

function isoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** "Today" in the workspace timezone, as a local Date at midnight. */
export function todayInZone(timeZone?: string): Date {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const [y, m, d] = parts.split("-").map(Number);
    return new Date(y, m - 1, d);
  } catch {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
}

export function resolveDateRange(filters: CampaignFilterState, timeZone?: string): { from: string | null; to: string | null } {
  const today = todayInZone(timeZone);
  const shift = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  switch (filters.datePreset) {
    case "today":
      return { from: isoDate(today), to: isoDate(today) };
    case "yesterday":
      return { from: isoDate(shift(-1)), to: isoDate(shift(-1)) };
    case "last7":
      return { from: isoDate(shift(-6)), to: isoDate(today) };
    case "last30":
      return { from: isoDate(shift(-29)), to: isoDate(today) };
    case "thisMonth":
      return { from: isoDate(new Date(today.getFullYear(), today.getMonth(), 1)), to: isoDate(today) };
    case "lastMonth":
      return {
        from: isoDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        to: isoDate(new Date(today.getFullYear(), today.getMonth(), 0))
      };
    case "custom":
      return { from: filters.dateFrom || null, to: filters.dateTo || null };
    default:
      return { from: null, to: null };
  }
}

type ParamValue = string | number | string[] | undefined;

export function filterParams(
  filters: CampaignFilterState,
  timeZone?: string,
  options: { includeStatus?: boolean } = {}
): Record<string, ParamValue> {
  const { from, to } = resolveDateRange(filters, timeZone);
  const params: Record<string, ParamValue> = { archive: filters.archive };
  if (filters.search.trim()) params.search = filters.search.trim();
  if (options.includeStatus !== false && filters.statuses.length) params.status = filters.statuses;
  if (filters.whatsappAccountIds.length) params.whatsapp_account_id = filters.whatsappAccountIds;
  if (filters.templateIds.length) params.template_id = filters.templateIds;
  if (filters.createdByUserId) params.created_by_user_id = filters.createdByUserId;
  if (filters.campaignId.trim()) params.campaign_id = filters.campaignId.trim();
  if (filters.errorText.trim()) params.error = filters.errorText.trim();
  if (from) params.date_from = from;
  if (to) params.date_to = to;
  return params;
}

/** Repeat array params (`status=a&status=b`) the way FastAPI expects. */
export function serializeParams(params: Record<string, ParamValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    if (Array.isArray(value)) value.forEach((item) => search.append(key, item));
    else search.append(key, String(value));
  }
  return search.toString();
}

const BASE = "/campaign-analytics";

async function getJson<T>(path: string, params: Record<string, ParamValue>, signal?: AbortSignal): Promise<T> {
  const response = await api.get<T>(path, {
    params,
    paramsSerializer: { serialize: serializeParams },
    signal
  });
  return response.data;
}

export const campaignAnalyticsApi = {
  summary: (params: Record<string, ParamValue>, signal?: AbortSignal) => getJson<CampaignSummary>(`${BASE}/summary`, params, signal),
  filterOptions: (signal?: AbortSignal) => getJson<CampaignFilterOptions>(`${BASE}/filter-options`, {}, signal),
  performance: (params: Record<string, ParamValue>, signal?: AbortSignal) =>
    getJson<PerformanceSeries>(`${BASE}/performance`, params, signal),
  list: (params: Record<string, ParamValue>, signal?: AbortSignal) => getJson<CampaignPage>(`${BASE}/campaigns`, params, signal),
  calendar: (params: Record<string, ParamValue>, signal?: AbortSignal) =>
    getJson<{ events: CalendarEvent[]; timezone: string; truncated: boolean }>(`${BASE}/calendar`, params, signal),
  details: (id: string, signal?: AbortSignal) => getJson<CampaignDetails>(`${BASE}/campaigns/${id}`, {}, signal),
  recipients: (id: string, params: Record<string, ParamValue>, signal?: AbortSignal) =>
    getJson<RecipientPage>(`${BASE}/campaigns/${id}/recipients`, params, signal),
  preview: (id: string, recipientId?: string, signal?: AbortSignal) =>
    getJson<MessagePreview>(`${BASE}/campaigns/${id}/message-preview`, recipientId ? { recipient_id: recipientId } : {}, signal),
  logs: (id: string, signal?: AbortSignal) =>
    getJson<{ events: ActivityEvent[]; is_complete_audit_log: boolean }>(`${BASE}/campaigns/${id}/logs`, {}, signal),
  async exportCampaigns(params: Record<string, ParamValue>, format: "csv" | "xlsx") {
    const response = await api.get<Blob>(`${BASE}/campaigns/export`, {
      params: { ...params, format },
      paramsSerializer: { serialize: serializeParams },
      responseType: "blob"
    });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement("a");
    link.href = url;
    link.download = `campaigns-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  async exportRecipients(id: string, format: "csv" | "xlsx") {
    const response = await api.get<Blob>(`/campaigns/${id}/recipients/export`, { params: { format }, responseType: "blob" });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement("a");
    link.href = url;
    link.download = `campaign-${id}-recipients.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};

export const campaignKeys = {
  all: ["campaigns", "analytics"] as const,
  summary: (params: unknown) => ["campaigns", "analytics", "summary", params] as const,
  filterOptions: ["campaigns", "analytics", "filter-options"] as const,
  performance: (params: unknown) => ["campaigns", "analytics", "performance", params] as const,
  list: (params: unknown) => ["campaigns", "analytics", "list", params] as const,
  calendar: (params: unknown) => ["campaigns", "analytics", "calendar", params] as const,
  details: (id: string) => ["campaigns", "analytics", "details", id] as const,
  recipients: (id: string, params: unknown) => ["campaigns", "analytics", "recipients", id, params] as const,
  preview: (id: string, recipientId?: string) => ["campaigns", "analytics", "preview", id, recipientId ?? "sample"] as const,
  logs: (id: string) => ["campaigns", "analytics", "logs", id] as const
};
