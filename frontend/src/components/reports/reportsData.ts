import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { zoneOffsetHours } from "../../lib/analyticsEngine";
import { resolveRange, type ContactRow, type ReportFilters, type ReportTabId, type ReportViewId } from "../../lib/reportsHelpers";

export type ViewProps = {
  days: number;
  filters: ReportFilters;
  timeZone: string;
  perms: string[];
  goTo: (tab: ReportTabId, view?: ReportViewId) => void;
  onTimeZone?: (timeZone: string) => void;
};

export function useReport<T>(path: string, params: Record<string, string | number> | undefined, enabled = true) {
  return useQuery({
    queryKey: ["reports", path, params ?? {}],
    queryFn: async ({ signal }) => (await api.get<T>(path, { params, signal })).data,
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    retry: (count, error) => (error as { response?: { status?: number } })?.response?.status !== 403 && count < 1
  });
}

export type OverviewReport = {
  period_days: number;
  total_contacts: number;
  new_contacts: number;
  contacts_with_name: number;
  contacts_without_name: number;
  two_way_engaged: number;
  waiting_team_reply: number;
  waiting_customer_reply: number;
  no_interaction: number;
  campaigns_in_period: number;
  open_conversations: number;
  sla_breaches: number;
  inactive_contacts: number;
  changes_pct?: Record<string, number | null>;
};

export type SlaSummary = {
  total_conversations: number;
  first_response_avg_minutes: number | null;
  resolution_avg_minutes: number | null;
  sla_compliance_pct: number | null;
  sla_breaches_open: number;
  sla_target_first_response_minutes: number;
  sla_target_resolution_minutes: number;
};

export type Csat = { total_ratings: number; average_score: number | null; promoters_pct: number | null; by_score?: Record<string, number> };

export type Insight = {
  level: "success" | "warning" | "critical" | "info";
  code: string;
  title: string;
  message: string;
  title_key?: string;
  message_key?: string;
  params?: Record<string, string | number>;
  action_path: string | null;
};

export type ExecutiveReport = {
  period_days: number;
  generated_at: string;
  overview: OverviewReport;
  sla: SlaSummary;
  csat: Csat;
  insights: Insight[];
};

export type ConversationsReport = {
  period_days: number;
  sla_target_minutes: number;
  summary: {
    open: number;
    pending: number;
    closed: number;
    created_in_period: number;
    sla_breaches: number;
    avg_first_response_minutes: number | null;
    avg_resolution_minutes: number | null;
  };
  sla_breaches: (ContactRow & { conversation_id: string })[];
};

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

export type ServerTeam = {
  id: string | null;
  name: string;
  members: AgentRow[];
  open: number;
  closed: number;
  deals: number;
};

export type TeamReport = { period_days: number; summary: SlaSummary & { csat: Csat }; agents: AgentRow[]; teams?: ServerTeam[] };

function zoneSuffix(timeZone: string, isoDate: string) {
  const offset = zoneOffsetHours(timeZone, new Date(`${isoDate}T12:00:00Z`));
  const sign = offset >= 0 ? "+" : "-";
  const hours = Math.trunc(Math.abs(offset));
  const minutes = Math.round((Math.abs(offset) - hours) * 60);
  return `${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** Inclusive calendar dates as workspace-local midnights, matching the campaign report. */
export function workspaceBounds(from: string, to: string, timeZone: string) {
  const [year, month, day] = to.split("-").map(Number);
  const end = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  return {
    date_from: `${from}T00:00:00${zoneSuffix(timeZone, from)}`,
    date_to: `${end}T00:00:00${zoneSuffix(timeZone, end)}`
  };
}

export function scopeParams(filters: ReportFilters, days: number, timeZone: string): Record<string, string | number> {
  const params: Record<string, string | number> = { days };
  const range = resolveRange(filters, timeZone);
  if (range.from && range.to && range.to >= range.from) {
    params.date_from = `${range.from}T00:00:00`;
    const [year, month, day] = range.to.split("-").map(Number);
    const next = new Date(year, month - 1, day + 1);
    const end = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
    params.date_to = `${end}T00:00:00`;
  }
  if (filters.channelId) params.channel_id = filters.channelId;
  if (filters.teamId) params.team_id = filters.teamId;
  if (filters.memberId) params.membership_id = filters.memberId;
  return params;
}

export type TeamDef = { id: string; name: string; description: string | null; membership_ids: string[] };

export type TimeSeries = { period_days: number; series: { date: string; inbound: number; outbound: number }[] };

export type WhatsappAccount = {
  id: string;
  display_phone_number: string | null;
  verified_name: string | null;
  status: string;
  quality_rating: string | null;
  messaging_limit_tier: string | null;
  health_synced_at: string | null;
};

export type WhatsappReport = {
  summary: { connected_lines: number; active_lines: number; pending_templates: number; rejected_templates: number };
  accounts: WhatsappAccount[];
};

export type DerivedTeam = { id: string; name: string; members: AgentRow[]; open: number; closed: number; deals: number };

/** Team totals are the sum of their members' rows in the agents report. */
export function deriveTeams(teams: TeamDef[] | undefined, agents: AgentRow[] | undefined): DerivedTeam[] {
  const byId = new Map((agents ?? []).map((agent) => [agent.membership_id, agent]));
  return (teams ?? [])
    .map((team) => {
      const members = team.membership_ids.map((id) => byId.get(id)).filter((agent): agent is AgentRow => Boolean(agent));
      return {
        id: team.id,
        name: team.name,
        members,
        open: members.reduce((sum, agent) => sum + agent.open_conversations, 0),
        closed: members.reduce((sum, agent) => sum + agent.closed_conversations, 0),
        deals: members.reduce((sum, agent) => sum + agent.deals_won, 0)
      };
    })
    .sort((a, b) => b.closed - a.closed || b.open - a.open);
}

export function accountTone(status: string): "green" | "amber" | "red" | "gray" {
  const value = status.toLowerCase();
  if (["active", "connected"].includes(value)) return "green";
  if (["pending", "restricted"].includes(value)) return "amber";
  if (["archived"].includes(value)) return "gray";
  return "red";
}
