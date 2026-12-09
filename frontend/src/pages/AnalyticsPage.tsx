import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import {
  type AgentRow,
  type AnalyticsDepth,
  type AnalyticsInsight,
  type AnalyticsOverview,
  type CampaignAnalytics,
  type CustomerFunnel,
  type RevenueAnalytics,
  type TimeSeriesPoint
} from "../lib/analyticsHelpers";
import {
  buildAdvisor,
  buildDocumentedInsights,
  completedDays,
  dailyAnomalies,
  forecastVolume,
  funnelConversions,
  heatmapPeak,
  peakWindows,
  periodChanges,
  rankCampaigns,
  shiftHeatmap,
  zoneOffsetHours,
  type CampaignSample,
  type Finding
} from "../lib/analyticsEngine";
import { analyticsPeriodValue, applyAnalyticsPeriod, customSpanDays, rollingAnalyticsDays } from "../lib/analyticsPeriod";
import { todayIn } from "../lib/reportsHelpers";
import type { CtwaDashboard } from "../lib/growthFeatures";
import { campaignAnalyticsApi, campaignKeys, type CampaignRow } from "../components/campaigns/campaignAnalytics";
import { CIcon, type CampaignIconName } from "../components/campaigns/CampaignIcons";
import { formatTime } from "../components/campaigns/campaignUi";
import {
  AdvisorView,
  AiAnalyticsView,
  CampaignsView,
  ChannelsView,
  ConversationsView,
  CustomersView,
  ForecastView,
  GrowthView,
  OverviewView,
  SalesView,
  TeamView
} from "../components/analytics/AnalyticsViews";
import { CampaignFocus, InsightStrip } from "../components/analytics/InsightStrip";
import { Drawer, ExportMenu, Note } from "../components/reports/ReportsKit";
import type { WhatsappReport } from "../components/reports/reportsData";
import "../components/campaigns/campaigns.css";
import "../components/reports/reports.css";
import "../components/analytics/analytics.css";

const DEFAULT_TZ = "Asia/Kuwait";
const PERIODS = [7, 30, 90];

type TabId = "overview" | "customers" | "campaigns" | "service" | "sales" | "channels" | "advisor";
type ViewId = "conversations" | "team" | "channels" | "growth" | "ai" | "actions" | "forecast";

const TABS: { id: TabId; icon: CampaignIconName; views: ViewId[] }[] = [
  { id: "overview", icon: "report", views: [] },
  { id: "customers", icon: "users", views: [] },
  { id: "campaigns", icon: "megaphone", views: [] },
  { id: "service", icon: "reply", views: ["conversations", "team"] },
  { id: "sales", icon: "cart", views: [] },
  { id: "channels", icon: "send", views: ["channels", "growth", "ai"] },
  { id: "advisor", icon: "layers", views: ["actions", "forecast"] }
];

/** Old `?tab=` values keep opening the screen they used to. */
const LEGACY: Record<string, { tab: TabId; view?: ViewId }> = {
  live: { tab: "overview" },
  team: { tab: "service", view: "team" },
  customers: { tab: "customers" },
  revenue: { tab: "sales" },
  insights: { tab: "advisor", view: "actions" },
  growth: { tab: "channels", view: "growth" }
};

type Engagement = { summary: { two_way_engaged: number; waiting_team_reply: number; waiting_customer_reply: number; no_interaction: number } };
type Inactivity = { summary: { dormant: number; never_messaged: number; total_inactive: number } };
type FollowUps = { overdue: number; unassigned: number; loss_reasons: Record<string, number>; lost_total: number };
type AiMetrics = { total: number; auto_reply_count: number; suggest_count: number; fail_count: number };
type Automations = { summary: { total_runs: number; success_rate: number | null } };

function sampleOf(row: CampaignRow): CampaignSample {
  const sent = row.metrics.sent;
  return {
    id: row.id,
    name: row.name,
    sent,
    readRate: row.metrics.read_rate,
    failed: row.metrics.failed,
    failRate: sent > 0 ? Math.round((row.metrics.failed / sent) * 1000) / 10 : null
  };
}

function iso(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addOneCalendarDay(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function zonedMidnight(isoDate: string, timeZone: string) {
  const offset = zoneOffsetHours(timeZone, new Date(`${isoDate}T12:00:00Z`));
  const sign = offset >= 0 ? "+" : "-";
  const hours = Math.trunc(Math.abs(offset));
  const minutes = Math.round((Math.abs(offset) - hours) * 60);
  return `${isoDate}T00:00:00${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export default function AnalyticsPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [timeZone, setTimeZone] = useState(DEFAULT_TZ);
  const [selected, setSelected] = useState<Finding | null>(null);
  const [heatCell, setHeatCell] = useState<{ dow: number; hour: number; count: number } | null>(null);

  const requested = searchParams.get("tab");
  const legacy = requested ? LEGACY[requested] : undefined;
  const tab = TABS.find((item) => item.id === (legacy?.tab ?? requested)) ?? TABS[0];
  const requestedView = legacy?.view ?? searchParams.get("view");
  const view = tab.views.find((item) => item === requestedView) ?? tab.views[0];
  const daysParam = Number(searchParams.get("days"));
  const rollingDays = rollingAnalyticsDays(PERIODS.includes(daysParam) ? daysParam : 30);
  const channelId = searchParams.get("channel") ?? "";
  const teamId = searchParams.get("team") ?? "";
  const memberId = searchParams.get("member") ?? "";
  const dateFrom = searchParams.get("from") ?? "";
  const dateTo = searchParams.get("to") ?? "";
  const periodValue = analyticsPeriodValue(rollingDays, dateFrom, dateTo, searchParams.get("period"));
  const customDays = periodValue === "custom" ? customSpanDays(dateFrom, dateTo) : null;
  const days = customDays ?? rollingDays;
  const scopeParams = {
    days,
    ...(customDays
      ? { date_from: zonedMidnight(dateFrom, timeZone), date_to: zonedMidnight(addOneCalendarDay(dateTo), timeZone) }
      : {}),
    ...(channelId ? { channel_id: channelId } : {}),
    ...(teamId ? { team_id: teamId } : {}),
    ...(memberId ? { membership_id: memberId } : {})
  };
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    let changed = false;
    if (next.get("tab") !== tab.id) {
      next.set("tab", tab.id);
      changed = true;
    }
    if (view && next.get("view") !== view) {
      next.set("view", view);
      changed = true;
    }
    if (!view && next.has("view")) {
      next.delete("view");
      changed = true;
    }
    if (!PERIODS.includes(daysParam) && next.has("days")) {
      next.delete("days");
      changed = true;
    }
    if (changed) setSearchParams(next, { replace: true });
  }, [daysParam, searchParams, setSearchParams, tab.id, view]);

  const go = (nextTab: TabId, nextView?: ViewId) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", nextTab);
    if (nextView) next.set("view", nextView);
    else next.delete("view");
    setSearchParams(next);
  };
  const setPeriod = (value: string) => {
    const today = todayIn(timeZone);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (rollingDays - 1));
    setSearchParams(applyAnalyticsPeriod(searchParams, value, { from: iso(start), to: iso(today) }));
  };

  const range = useMemo(() => {
    if (customDays) return { from: dateFrom, to: dateTo };
    const today = todayIn(timeZone);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (rollingDays - 1));
    return { from: iso(start), to: iso(today) };
  }, [customDays, dateFrom, dateTo, rollingDays, timeZone]);
  const campaignBase = useMemo(() => ({ archive: "active" as const, date_from: range.from, date_to: range.to }), [range]);

  const query = { staleTime: 60_000, refetchOnWindowFocus: false, placeholderData: keepPreviousData, retry: (count: number, error: unknown) => (error as { response?: { status?: number } })?.response?.status !== 403 && count < 1 };

  const overview = useQuery({
    queryKey: ["analytics-overview", scopeParams],
    queryFn: async ({ signal }) => (await api.get<AnalyticsOverview>("/platform/analytics/overview", { params: scopeParams, signal })).data,
    ...query,
    refetchInterval: tab.id === "overview" ? 15_000 : false
  });
  const series = useQuery({
    queryKey: ["analytics-time-series", scopeParams],
    queryFn: async ({ signal }) => (await api.get<{ series: TimeSeriesPoint[] }>("/platform/analytics/time-series", { params: scopeParams, signal })).data,
    ...query
  });
  const heatmap = useQuery({
    queryKey: ["analytics-heatmap", scopeParams],
    queryFn: async ({ signal }) => (await api.get<{ matrix: number[][]; peak: number }>("/platform/analytics/heatmap", { params: scopeParams, signal })).data,
    ...query
  });
  const funnel = useQuery({
    queryKey: ["analytics-funnel", scopeParams],
    queryFn: async ({ signal }) => (await api.get<CustomerFunnel & { total_contacts?: number }>("/platform/analytics/customer-funnel", { params: scopeParams, signal })).data,
    ...query
  });
  const platformCampaigns = useQuery({
    queryKey: ["analytics-campaigns", scopeParams],
    queryFn: async ({ signal }) => (await api.get<CampaignAnalytics>("/platform/analytics/campaigns", { params: scopeParams, signal })).data,
    ...query
  });
  const agents = useQuery({
    queryKey: ["analytics-agents", scopeParams],
    queryFn: async ({ signal }) => (await api.get<AgentRow[]>("/platform/analytics/agents", { params: scopeParams, signal })).data,
    ...query
  });
  const revenue = useQuery({
    queryKey: ["analytics-revenue", scopeParams],
    queryFn: async ({ signal }) => (await api.get<RevenueAnalytics>("/platform/analytics/revenue", { params: scopeParams, signal })).data,
    ...query
  });
  const insights = useQuery({
    queryKey: ["analytics-insights", scopeParams],
    queryFn: async ({ signal }) => (await api.get<{ insights: AnalyticsInsight[] }>("/platform/analytics/insights", { params: scopeParams, signal })).data,
    enabled: tab.id === "advisor",
    ...query
  });
  const ctwa = useQuery({
    queryKey: ["ctwa-dashboard", scopeParams],
    queryFn: async ({ signal }) => (await api.get<CtwaDashboard>("/platform/growth/ctwa-dashboard", { params: scopeParams, signal })).data,
    enabled: tab.id === "channels" && view === "growth",
    ...query
  });
  const engagement = useQuery({
    queryKey: ["analytics-engagement", days],
    queryFn: async ({ signal }) => (await api.get<Engagement>("/reports/engagement", { params: { days }, signal })).data,
    ...query
  });
  const inactivity = useQuery({
    queryKey: ["analytics-inactivity", days],
    queryFn: async ({ signal }) => (await api.get<Inactivity>("/reports/inactivity", { params: { days }, signal })).data,
    ...query
  });
  const followUps = useQuery({
    queryKey: ["analytics-followups"],
    queryFn: async ({ signal }) => (await api.get<FollowUps>("/platform/crm/follow-up-counts", { signal })).data,
    ...query
  });
  const whatsapp = useQuery({
    queryKey: ["analytics-whatsapp"],
    queryFn: async ({ signal }) => (await api.get<WhatsappReport>("/reports/whatsapp", { signal })).data,
    enabled: tab.id === "channels",
    ...query
  });
  const ai = useQuery({
    queryKey: ["analytics-ai", days],
    queryFn: async ({ signal }) => (await api.get<AiMetrics>("/knowledge/ai/metrics", { params: { days: Math.min(days, 365) }, signal })).data,
    ...query
  });
  const automations = useQuery({
    queryKey: ["analytics-automations", days],
    queryFn: async ({ signal }) => (await api.get<Automations>("/reports/automations", { params: { days }, signal })).data,
    enabled: tab.id === "channels" && view === "ai",
    ...query
  });
  const depth = useQuery({
    queryKey: ["analytics-depth", scopeParams],
    queryFn: async ({ signal }) => (await api.get<AnalyticsDepth>("/platform/analytics/depth", { params: scopeParams, signal })).data,
    ...query
  });
  const scopedCampaignBase = useMemo(() => {
    const accountId = depth.data?.options.channels.find((item) => item.id === channelId)?.whatsapp_account_id;
    return accountId ? { ...campaignBase, whatsapp_account_id: [accountId] } : campaignBase;
  }, [campaignBase, channelId, depth.data]);
  const campSummary = useQuery({
    queryKey: campaignKeys.summary(scopedCampaignBase),
    queryFn: ({ signal }) => campaignAnalyticsApi.summary(scopedCampaignBase, signal),
    ...query
  });
  const readList = useQuery({
    queryKey: campaignKeys.list({ ...scopedCampaignBase, sort: "read", order: "desc", page: 1, page_size: 20 }),
    queryFn: ({ signal }) => campaignAnalyticsApi.list({ ...scopedCampaignBase, sort: "read", order: "desc", page: 1, page_size: 20 }, signal),
    ...query
  });
  const failedList = useQuery({
    queryKey: campaignKeys.list({ ...scopedCampaignBase, sort: "failed", order: "desc", page: 1, page_size: 20 }),
    queryFn: ({ signal }) => campaignAnalyticsApi.list({ ...scopedCampaignBase, sort: "failed", order: "desc", page: 1, page_size: 20 }, signal),
    ...query
  });

  useEffect(() => {
    const reported = campSummary.data?.timezone;
    if (reported && reported !== timeZone) setTimeZone(reported);
  }, [campSummary.data?.timezone, timeZone]);

  const matrix = useMemo(() => shiftHeatmap(heatmap.data?.matrix ?? Array.from({ length: 7 }, () => Array(24).fill(0)), zoneOffsetHours(timeZone)), [heatmap.data, timeZone]);
  const windows = useMemo(() => peakWindows(matrix), [matrix]);
  const changes = useMemo(
    () => (overview.data ? periodChanges(overview.data.current, overview.data.previous, ["messages_outbound", "messages_inbound", "conversations", "new_contacts", "revenue_won"]) : []),
    [overview.data]
  );
  const steps = useMemo(() => funnelConversions(funnel.data?.funnel ?? []), [funnel.data]);
  const done = useMemo(() => completedDays(series.data?.series ?? []), [series.data]);
  const forecast = useMemo(() => forecastVolume(done.map((point) => point.outbound)), [done]);
  const anomalies = useMemo(() => dailyAnomalies(series.data?.series ?? []), [series.data]);
  const rankedRead = useMemo(() => rankCampaigns((readList.data?.items ?? []).map(sampleOf)), [readList.data]);
  const rankedFailed = useMemo(() => rankCampaigns((failedList.data?.items ?? []).map(sampleOf)), [failedList.data]);
  const legacyRanked = useMemo(
    () =>
      rankCampaigns(
        (platformCampaigns.data?.campaigns ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          sent: item.sent,
          readRate: item.read_rate,
          failed: item.failed,
          failRate: item.sent > 0 ? Math.round((item.failed / item.sent) * 1000) / 10 : null
        }))
      ),
    [platformCampaigns.data]
  );

  const adviceCampaign = campSummary.data
    ? { sent: campSummary.data.sent, failed: campSummary.data.failed, deliveryRate: campSummary.data.delivery_rate }
    : campSummary.isError && platformCampaigns.data
      ? { sent: platformCampaigns.data.summary.sent, failed: platformCampaigns.data.summary.failed, deliveryRate: platformCampaigns.data.summary.delivery_rate }
      : null;
  const outbound = overview.data?.current.messages_outbound ?? 0;
  const inbound = overview.data?.current.messages_inbound ?? 0;
  const weakestRead = useMemo(() => {
    const rows = (readList.data?.items ?? []).map(sampleOf).filter((row) => row.sent >= 30 && row.readRate != null);
    return [...rows].sort((a, b) => (a.readRate ?? 0) - (b.readRate ?? 0) || b.sent - a.sent)[0] ?? null;
  }, [readList.data]);
  const documented = useMemo(
    () =>
      buildDocumentedInsights({
        changes,
        slaBreaches: overview.data?.sla.sla_breaches_open ?? null,
        waiting: overview.data?.live.waiting_team_reply ?? null,
        delivery: campSummary.data ? { sent: campSummary.data.sent, failed: campSummary.data.failed, rate: campSummary.data.delivery_rate } : null,
        weakestRead: weakestRead ? { id: weakestRead.id, name: weakestRead.name, sent: weakestRead.sent, readRate: weakestRead.readRate } : null,
        sampleDays: done.length
      }),
    [campSummary.data, changes, done.length, overview.data, weakestRead]
  );

  const findings = useMemo(
    () =>
      buildAdvisor({
        overview: overview.data
          ? { current: overview.data.current, previous: overview.data.previous, waitingNow: overview.data.live.waiting_team_reply, slaBreaches: overview.data.sla.sla_breaches_open }
          : null,
        campaign: adviceCampaign,
        strongest: (readList.data ? rankedRead.strongest[0] : legacyRanked.strongest[0]) ?? null,
        weakest: rankedFailed.weakest[0] ?? null,
        funnelContacts: funnel.data?.total_contacts ?? null,
        funnelConversation: steps.find((step) => step.stage === "conversation")?.count ?? null,
        inactive: inactivity.data ? inactivity.data.summary.dormant + inactivity.data.summary.never_messaged : null,
        revenue: revenue.data ? { openDeals: revenue.data.open_deals, won: revenue.data.won_count } : null,
        overdueFollowUps: followUps.data?.overdue ?? null,
        agentsQuiet: (agents.data?.length ?? 0) > 0 && (agents.data ?? []).every((agent) => agent.open_conversations + agent.closed_conversations === 0),
        aiDecisions: ai.data?.total ?? null,
        outboundShare: inbound + outbound > 0 ? Math.round((outbound / (inbound + outbound)) * 100) : null,
        peakHours: windows.hours,
        anomaly: anomalies[0] ?? null,
        forecast
      }),
    [adviceCampaign, agents.data, ai.data, anomalies, forecast, followUps.data, funnel.data, inactivity.data, inbound, legacyRanked.strongest, outbound, overview.data, rankedFailed.weakest, rankedRead.strongest, readList.data, revenue.data, steps, windows.hours]
  );

  const csat = useMemo(() => {
    const byScore = overview.data?.csat.by_score ?? {};
    return [5, 4, 3, 2, 1].map((score) => ({ score: `${score} ★`, count: byScore[String(score)] ?? 0 }));
  }, [overview.data]);

  const body = (() => {
    if (tab.id === "overview") {
      return <OverviewView overview={overview.data} loading={overview.isLoading} error={overview.error} onRetry={() => void overview.refetch()} changes={changes} findings={findings} onOpen={setSelected} />;
    }
    if (tab.id === "customers") {
      return <CustomersView steps={steps} engagement={engagement.data?.summary} inactive={inactivity.data?.summary} purchases={depth.data?.purchases} loading={funnel.isLoading} />;
    }
    if (tab.id === "campaigns") {
      return (
        <CampaignsView
          sent={campSummary.data?.sent ?? platformCampaigns.data?.summary.sent}
          delivery={campSummary.data?.delivery_rate ?? platformCampaigns.data?.summary.delivery_rate}
          read={campSummary.data?.read_rate ?? platformCampaigns.data?.summary.read_rate}
          failed={campSummary.data?.failed ?? platformCampaigns.data?.summary.failed}
          legacyDelivery={platformCampaigns.data?.summary.delivery_rate}
          strongest={readList.data ? rankedRead.strongest : legacyRanked.strongest}
          weakest={rankedFailed.weakest}
          excluded={readList.data ? rankedRead.excluded : legacyRanked.excluded}
          legacy={platformCampaigns.data}
          failures={depth.data?.failure_reasons}
          campaignReturn={depth.data?.campaign_return}
          loading={campSummary.isLoading && platformCampaigns.isLoading}
        />
      );
    }
    if (tab.id === "service" && view === "team") return <TeamView agents={agents.data ?? []} csat={csat} teams={depth.data?.teams} loading={agents.isLoading} />;
    if (tab.id === "service") {
      return <ConversationsView matrix={matrix} peak={heatmapPeak(matrix)} windows={windows} anomalies={anomalies} selected={heatCell} onSelect={setHeatCell} depth={depth.data} />;
    }
    if (tab.id === "sales") return <SalesView revenue={revenue.data} follow={followUps.data} loading={revenue.isLoading} />;
    if (tab.id === "channels" && view === "growth") return <GrowthView data={ctwa.data} error={ctwa.error} onRetry={() => void ctwa.refetch()} />;
    if (tab.id === "channels" && view === "ai") return <AiAnalyticsView metrics={ai.data} automations={automations.data?.summary} usage={depth.data?.ai} />;
    if (tab.id === "channels") return <ChannelsView accounts={whatsapp.data?.accounts ?? []} delivery={depth.data?.delivery_by_number} loading={whatsapp.isLoading} />;
    if (view === "forecast") return <ForecastView forecast={forecast} points={done.map((point) => ({ date: point.date, outbound: point.outbound }))} />;
    return <AdvisorView findings={findings} insights={insights.data?.insights ?? []} onOpen={setSelected} />;
  })();

  return (
    <main className="page analytics-page">
      <div className="cmp-dashboard rp an" dir={i18n.dir()}>
        <header className="cmp-header">
          <div className="cmp-header-text">
            <h1>{t("pages.analytics")}</h1>
            <p>{t("analyticsUi.subtitle")}</p>
          </div>
          <div className="cmp-header-actions">
            {overview.dataUpdatedAt > 0 && <span className="cmp-updated">{t("analyticsUi.updated", { time: formatTime(new Date(overview.dataUpdatedAt).toISOString(), timeZone) })}</span>}
            <button type="button" className="cmp-btn cmp-btn-ghost" onClick={() => void queryClient.invalidateQueries({ predicate: (item) => ["analytics-overview", "analytics-time-series", "analytics-heatmap", "analytics-funnel", "analytics-campaigns", "analytics-agents", "analytics-revenue", "analytics-insights", "analytics-engagement", "analytics-inactivity", "analytics-followups", "analytics-whatsapp", "analytics-ai", "analytics-automations", "analytics-depth", "ctwa-dashboard", "campaigns"].includes(String(item.queryKey[0])) })}>
              <CIcon name="refresh" size={16} />
              <span className="cmp-btn-text">{t("analyticsUi.refresh")}</span>
            </button>
            <Link to={searchParams.get("campaign") ? `/reports?tab=campaigns&view=results&campaign=${searchParams.get("campaign")}&from=${range.from}&to=${range.to}` : `/reports?from=${range.from}&to=${range.to}${channelId ? `&channel=${channelId}` : ""}${teamId ? `&team=${teamId}` : ""}${memberId ? `&member=${memberId}` : ""}`} className="cmp-btn cmp-btn-ghost">
              <CIcon name="report" size={16} />
              <span className="cmp-btn-text">{t("analyticsUi.reports")}</span>
            </Link>
            <ExportMenu items={[{ label: t("analyticsUi.export"), path: "/reports/overview/export", days, baseName: `analytics-overview-${days}d` }]} />
          </div>
        </header>

        <nav className="rp-tabs" aria-label={t("pages.analytics")}>
          {TABS.map((item) => (
            <button key={item.id} type="button" className={`rp-tab${item.id === tab.id ? " is-active" : ""}`} aria-current={item.id === tab.id ? "page" : undefined} onClick={() => go(item.id)}>
              <CIcon name={item.icon} size={16} />
              <span>{t(`analyticsUi.tabs.${item.id}`)}</span>
            </button>
          ))}
        </nav>

        <section className="rp-filters" aria-label={t("analyticsUi.period")}>
          <label className="cmp-select rp-period">
            <CIcon name="calendar" size={15} />
            <select value={periodValue} aria-label={t("analyticsUi.period")} onChange={(event) => setPeriod(event.target.value)}>
              {PERIODS.map((period) => (
                <option key={period} value={String(period)}>
                  {t("analyticsUi.days", { count: period })}
                </option>
              ))}
              <option value="custom">{t("analyticsUi.filters.custom")}</option>
            </select>
          </label>
          {periodValue === "custom" && (
            <div className="rp-dates">
              <label>
                <span>{t("analyticsUi.filters.from")}</span>
                <input type="date" value={dateFrom} max={dateTo || undefined} aria-label={t("analyticsUi.filters.from")} onChange={(event) => setFilter("from", event.target.value)} />
              </label>
              <label>
                <span>{t("analyticsUi.filters.to")}</span>
                <input type="date" value={dateTo} min={dateFrom || undefined} aria-label={t("analyticsUi.filters.to")} onChange={(event) => setFilter("to", event.target.value)} />
              </label>
            </div>
          )}
          <div className="an-scope">
            <label className="an-field is-channel">
              <span>{t("analyticsUi.filters.channel")}</span>
              <select value={channelId} aria-label={t("analyticsUi.filters.channel")} onChange={(event) => setFilter("channel", event.target.value)}>
                <option value="">{t("analyticsUi.filters.allChannels")}</option>
                {(depth.data?.options.channels ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label className="an-field is-team">
              <span>{t("analyticsUi.filters.team")}</span>
              <select value={teamId} aria-label={t("analyticsUi.filters.team")} onChange={(event) => setFilter("team", event.target.value)}>
                <option value="">{t("analyticsUi.filters.allTeams")}</option>
                {(depth.data?.options.teams ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <label className="an-field is-member">
              <span>{t("analyticsUi.filters.member")}</span>
              <select value={memberId} aria-label={t("analyticsUi.filters.member")} onChange={(event) => setFilter("member", event.target.value)}>
                <option value="">{t("analyticsUi.filters.allMembers")}</option>
                {(depth.data?.options.members ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
          </div>
          <span className="rp-filters-end">
            <span className="rp-tz">{t("analyticsUi.timezone", { tz: timeZone })}</span>
          </span>
        </section>

        <Note>{t("analyticsUi.caveat")}</Note>

        {tab.views.length > 0 && (
          <div className="cmp-segmented rp-views" role="tablist">
            {tab.views.map((item) => (
              <button key={item} type="button" role="tab" aria-selected={item === view} className={item === view ? "is-active" : ""} onClick={() => go(tab.id, item)}>
                {t(`analyticsUi.views.${item}`)}
              </button>
            ))}
          </div>
        )}

        {(tab.id === "overview" || tab.id === "campaigns" || tab.id === "service") && (
          <InsightStrip
            insights={documented}
            timeZone={timeZone}
            days={days}
            channelId={channelId}
            teamId={teamId}
            memberId={memberId}
            evidence={{
              period: `${range.from} – ${range.to}`,
              previous: t("analyticsUi.days", { count: days }),
              channel: depth.data?.options.channels.find((item) => item.id === channelId)?.name ?? t("analyticsUi.documented.all"),
              team: depth.data?.options.teams.find((item) => item.id === teamId)?.name ?? t("analyticsUi.documented.all"),
              hours: windows.hours.length ? windows.hours.map((hour) => `${hour}:00`).join(", ") : t("analyticsUi.documented.none"),
              sample: String(done.length || t("analyticsUi.documented.none"))
            }}
          />
        )}
        {tab.id === "campaigns" && searchParams.get("campaign") && (
          <CampaignFocus id={searchParams.get("campaign") ?? ""} from={range.from} to={range.to} days={days} timeZone={timeZone} />
        )}
        <div className="rp-body">{body}</div>
      </div>
      {selected && (
        <Drawer title={t(`analyticsUi.findings.${selected.titleKey}.title`, selected.params)} icon="report" onClose={() => setSelected(null)} footer={selected.href ? <Link to={selected.href} className="cmp-btn cmp-btn-primary">{t("analyticsUi.open")}</Link> : undefined}>
          <p className="rp-pre">{t(`analyticsUi.findings.${selected.titleKey}.body`, selected.params)}</p>
          <Note>{t("analyticsUi.caveat")}</Note>
        </Drawer>
      )}
    </main>
  );
}
