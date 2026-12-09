import i18n from "../i18n";
import { api } from "./api";

export type AnalyticsTab = "live" | "team" | "customers" | "revenue" | "insights" | "growth";

export type AnalyticsOverview = {
  period_days: number;
  current: {
    messages_inbound: number;
    messages_outbound: number;
    conversations: number;
    new_contacts: number;
    revenue_won: number;
  };
  previous: Record<string, number>;
  changes_pct: Record<string, number | null>;
  sla: {
    first_response_avg_minutes: number | null;
    resolution_avg_minutes: number | null;
    sla_compliance_pct: number | null;
    sla_breaches_open: number;
  };
  csat: {
    average_score: number | null;
    promoters_pct: number | null;
    total_ratings: number;
    by_score: Record<string, number>;
  };
  live: {
    open_conversations: number;
    waiting_team_reply: number;
    messages_today: number;
    inbound_today: number;
    outbound_today: number;
  };
};

export type TimeSeriesPoint = { date: string; inbound: number; outbound: number };

export type AgentRow = {
  membership_id: string;
  user_name: string;
  role: string;
  open_conversations: number;
  closed_conversations: number;
  first_response_avg_minutes: number | null;
  sla_compliance_pct: number | null;
  csat_average: number | null;
  csat_count: number;
  deals_won: number;
};

export type CustomerFunnel = {
  funnel: Array<{ stage: string; label: string; count: number }>;
  period_days: number;
};

export type CampaignAnalytics = {
  summary: {
    campaigns: number;
    recipients: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    delivery_rate: number | null;
    read_rate: number | null;
  };
  campaigns: Array<{
    id: string;
    name: string;
    status: string;
    recipients: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    delivery_rate: number | null;
    read_rate: number | null;
  }>;
};

export type RevenueAnalytics = {
  pipeline_value: number;
  won_value: number;
  won_value_change_pct: number | null;
  open_deals: number;
  won_count: number;
  velocity_days: number | null;
  forecast: number;
  funnel: Array<{ stage: string; count: number }>;
};

export type AnalyticsInsight = {
  level: "success" | "warning" | "critical" | "info";
  code: string;
  title: string;
  message: string;
  title_key?: string;
  message_key?: string;
  params?: Record<string, string | number>;
  action_path: string | null;
};

export type DepthOption = { id: string; name: string; whatsapp_account_id?: string | null; phone?: string | null; user_id?: string };

export type AnalyticsDepth = {
  reply_rate: number | null;
  outbound_conversations: number;
  replied_conversations: number;
  link_clicks: number;
  link_clicks_scoped: boolean;
  failure_reasons: { code: string; count: number }[];
  delivery_by_number: { phone: string; name: string | null; sent: number; delivered: number; read: number; failed: number; delivery_rate: number | null }[];
  wait_by_hour: { hour: number; average_minutes: number | null; samples: number }[];
  reopens: number;
  transfers: number;
  topics: { code: string; count: number }[];
  complaints: number;
  questions: number;
  repeated_questions: { text: string; count: number }[];
  tone: { enabled: boolean; estimate: boolean; method: string; positive: number; frustrated: number; urgent: number; neutral: number };
  ai: { decisions: number; by_outcome: { outcome: string; count: number }[]; prompt_tokens: number | null; completion_tokens: number | null; cost: number | null; cost_recorded: boolean };
  purchases: { available: boolean; orders: number; contacts: number; value: number; currency: string | null; segments: { code: string; contacts: number }[] };
  campaign_return: { won_value: number; purchase_value: number; cost: number | null; roi: number | null; cost_recorded: boolean };
  teams: { id: string | null; name: string; members: number; open_conversations: number; closed_conversations: number; deals_won: number }[];
  options: { channels: DepthOption[]; teams: DepthOption[]; members: DepthOption[] };
};

export const STAGE_LABELS: Record<string, string> = {
  get lead() { return i18n.t("crm.stageLead"); },
  get qualified() { return i18n.t("crm.stageQualified"); },
  get proposal() { return i18n.t("crm.stageProposal"); },
  get won() { return i18n.t("crm.stageWon"); },
  get lost() { return i18n.t("crm.stageLost"); }
};

export const DAY_LABELS = {
  get ar() { return ["أحد", "إث", "ثل", "أر", "خم", "جم", "سب"]; },
  get en() { return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]; },
  get current() { return i18n.language === "en" ? this.en : this.ar; }
};

export function formatChange(value: number | null | undefined) {
  if (value == null) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value}%`;
}

export function changeClass(value: number | null | undefined) {
  if (value == null) return "";
  if (value > 0) return "analytics-change-up";
  if (value < 0) return "analytics-change-down";
  return "";
}

export async function downloadAnalyticsExport(path: string, filename: string) {
  const response = await api.get(`${path}?format=xlsx`, { responseType: "arraybuffer" });
  const blob = new Blob([response.data], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
