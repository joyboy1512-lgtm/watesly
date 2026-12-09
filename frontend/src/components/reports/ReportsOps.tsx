import { useEffect, useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { percentChange, resolveRange, rollingPresetForDays, type ContactRow, type ReportFilters } from "../../lib/reportsHelpers";
import { campaignAnalyticsApi, campaignKeys } from "../campaigns/campaignAnalytics";
import { CIcon } from "../campaigns/CampaignIcons";
import { formatDateTime, formatNumber, formatRate } from "../campaigns/campaignUi";
import {
  ActivityChart,
  Badge,
  Card,
  DataTable,
  Donut,
  Drawer,
  EmptyState,
  ErrorState,
  HBars,
  Kpi,
  KpiGrid,
  Note,
  SERIES_COLORS,
  SkeletonBlock,
  StatList,
  formatMinutes,
  formatPercent,
  type Column
} from "./ReportsKit";
import {
  accountTone,
  scopeParams,
  useReport,
  type AgentRow,
  type ConversationsReport,
  type ExecutiveReport,
  type OverviewReport,
  type ServerTeam,
  type TeamReport,
  type TimeSeries,
  type ViewProps,
  type WhatsappReport
} from "./reportsData";
import { ReportFlow } from "./ReportFlow";

function serviceAnalyticsHref(filters: ReportFilters, timeZone: string, tab: string, view?: string) {
  const range = resolveRange(filters, timeZone);
  const params = new URLSearchParams({ tab });
  if (view) params.set("view", view);
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  if (filters.channelId) params.set("channel", filters.channelId);
  if (filters.teamId) params.set("team", filters.teamId);
  if (filters.memberId) params.set("member", filters.memberId);
  return `/analytics?${params.toString()}`;
}

function useRoleLabel() {
  const { t } = useTranslation();
  return (role: string) => t(`reportsUi.roles.${role}`, { defaultValue: role });
}

function useAccountStatusLabel() {
  const { t } = useTranslation();
  return (status: string) => t(`reportsUi.channels.statusValues.${status.toLowerCase()}`, { defaultValue: status });
}

const INSIGHT_TONE = { success: "green", warning: "amber", critical: "red", info: "blue" } as const;

export function OverviewView({ days, filters, timeZone, perms, goTo, onTimeZone }: ViewProps) {
  const { t } = useTranslation();
  const o = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.overview.${key}`, opts);
  const compareDays = Math.min(days * 2, 365);
  const canCompare = filters.compare && days * 2 <= 365;

  const scoped = useMemo(() => scopeParams(filters, days, timeZone), [filters, days, timeZone]);
  const executive = useReport<ExecutiveReport>("/reports/executive", scoped);
  const conversations = useReport<ConversationsReport>("/reports/conversations", scoped);
  const series = useReport<TimeSeries>("/platform/analytics/time-series", scoped);
  const team = useReport<TeamReport>("/reports/team", scoped);
  const whatsapp = useReport<WhatsappReport>("/reports/whatsapp", undefined);
  const overviewDouble = useReport<OverviewReport>("/reports/overview", { days: compareDays }, canCompare);
  const conversationsDouble = useReport<ConversationsReport>("/reports/conversations", { days: compareDays }, canCompare);

  const campaignParams = useMemo(() => {
    const range = resolveRange({ ...filters, preset: rollingPresetForDays(days) }, timeZone);
    return { archive: "active", ...(range.from ? { date_from: range.from } : {}), ...(range.to ? { date_to: range.to } : {}) };
  }, [filters, days, timeZone]);
  const campaigns = useQuery({
    queryKey: campaignKeys.summary(campaignParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.summary(campaignParams, signal),
    enabled: perms.includes("campaigns.view"),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData
  });
  const reportedZone = campaigns.data?.timezone;
  useEffect(() => {
    if (reportedZone && reportedZone !== timeZone) onTimeZone?.(reportedZone);
  }, [reportedZone, timeZone, onTimeZone]);

  const ov = executive.data?.overview;
  const sla = executive.data?.sla;
  const conv = conversations.data?.summary;
  const newContactsDelta = canCompare && ov && overviewDouble.data ? percentChange(ov.new_contacts, overviewDouble.data.new_contacts - ov.new_contacts) : undefined;
  const periodConvDelta =
    canCompare && conv && conversationsDouble.data ? percentChange(conv.created_in_period, conversationsDouble.data.summary.created_in_period - conv.created_in_period) : undefined;
  const slaMinutes = conversations.data?.sla_target_minutes ?? sla?.sla_target_first_response_minutes ?? 15;
  const loadingExec = executive.isLoading;
  const loadingConv = conversations.isLoading;

  const topAgents = useMemo(
    () => [...(team.data?.agents ?? [])].sort((a, b) => b.closed_conversations - a.closed_conversations || b.open_conversations - a.open_conversations).slice(0, 5),
    [team.data]
  );
  const derivedTeams = team.data?.teams ?? [];

  if (executive.isError && conversations.isError) return <ErrorState error={executive.error} onRetry={() => void executive.refetch()} />;

  return (
    <div className="rp-view">
      <ReportFlow
        days={days}
        filters={filters}
        timeZone={timeZone}
        perms={perms}
        analyzeHref={serviceAnalyticsHref(filters, timeZone, "service", "conversations")}
        analyzeLabel={t("reportsUi.flow.analyzeConversations")}
      />
      <Note>{t("reportsUi.flow.snapshotNote")}</Note>
      <KpiGrid columns={4}>
        <Kpi icon="reply" tone="teal" label={o("conversationsInPeriod")} tip={o("conversationsInPeriodTip")} value={conv?.created_in_period} loading={loadingConv} delta={periodConvDelta} onClick={() => goTo("conversations", "status")} />
        <Kpi icon="open" tone="blue" label={o("open")} tip={o("openTip")} value={conv?.open} loading={loadingConv} onClick={() => goTo("conversations", "status")} />
        <Kpi icon="pause" tone="amber" label={o("pending")} tip={o("pendingTip")} value={conv?.pending} loading={loadingConv} onClick={() => goTo("conversations", "status")} />
        <Kpi icon="check" tone="green" label={o("closed")} tip={o("closedTip")} value={conv?.closed} loading={loadingConv} onClick={() => goTo("conversations", "status")} />
        <Kpi icon="users" tone="cyan" label={o("newContacts")} tip={o("newContactsTip")} value={ov?.new_contacts} loading={loadingExec} delta={newContactsDelta} onClick={() => goTo("contacts", "customers")} />
        <Kpi icon="clock" tone="purple" label={o("firstResponse")} tip={o("firstResponseTip")} value={sla ? sla.first_response_avg_minutes : undefined} display={formatMinutes} loading={loadingExec} onClick={() => goTo("agents", "performance")} />
        <Kpi icon="flag" tone="slate" label={o("resolution")} tip={o("resolutionTip")} value={sla ? sla.resolution_avg_minutes : undefined} display={formatMinutes} loading={loadingExec} onClick={() => goTo("agents", "performance")} />
        <Kpi
          icon="alert"
          tone="red"
          label={o("slaBreaches")}
          tip={o("slaBreachesTip", { minutes: slaMinutes })}
          value={conv?.sla_breaches}
          loading={loadingConv}
          hint={sla?.sla_compliance_pct != null ? `${o("slaCompliance")}: ${formatPercent(sla.sla_compliance_pct)}` : undefined}
          onClick={() => goTo("conversations", "status")}
        />
      </KpiGrid>

      <div className="rp-grid rp-grid-main">
        <Card title={o("activity")} tip={o("activityTip")}>
          {series.isLoading ? (
            <SkeletonBlock />
          ) : series.isError ? (
            <ErrorState error={series.error} onRetry={() => void series.refetch()} />
          ) : (
            <ActivityChart
              points={series.data?.series ?? []}
              series={[
                { key: "inbound", label: o("inbound"), color: SERIES_COLORS.primary },
                { key: "outbound", label: o("outbound"), color: SERIES_COLORS.secondary }
              ]}
              emptyLabel={t("reportsUi.state.empty")}
            />
          )}
        </Card>
        <Card title={o("insights")}>
          {loadingExec ? (
            <SkeletonBlock />
          ) : (executive.data?.insights ?? []).length ? (
            <ul className="rp-insights">
              {(executive.data?.insights ?? []).map((insight) => (
                <li key={insight.code} className={`rp-insight tone-${INSIGHT_TONE[insight.level] ?? "blue"}`}>
                  <span className="cmp-dot" />
                  <div>
                    <strong>{insight.title_key ? t(insight.title_key, insight.params) : insight.title}</strong>
                    <p>{insight.message_key ? t(insight.message_key, insight.params) : insight.message}</p>
                    {insight.action_path && (
                      <Link to={insight.action_path} className="cmp-link-button">
                        {t("reportsUi.table.open")}
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cmp-empty-inline">{t("reportsUi.state.empty")}</p>
          )}
        </Card>
      </div>

      <div className="rp-grid rp-grid-2">
        <Card
          title={o("channels")}
          actions={
            <button type="button" className="cmp-link-button" onClick={() => goTo("channels")}>
              {o("viewAll")}
            </button>
          }
        >
          <ChannelMiniList report={whatsapp.data} loading={whatsapp.isLoading} />
        </Card>
        <Card
          title={o("agents")}
          tip={o("agentsHint")}
          actions={
            <button type="button" className="cmp-link-button" onClick={() => goTo("agents", "performance")}>
              {o("viewAll")}
            </button>
          }
        >
          {team.isLoading ? (
            <SkeletonBlock />
          ) : (
            <HBars
              rows={topAgents.map((agent) => ({ key: agent.membership_id, label: agent.user_name, values: [agent.closed_conversations] }))}
              series={[{ label: t("reportsUi.agents.closedConv"), color: SERIES_COLORS.primary }]}
              emptyLabel={o("noAgents")}
            />
          )}
        </Card>
        {perms.includes("conversations.view") && (
          <Card
            title={o("teams")}
            tip={o("teamsHint")}
            actions={
              <button type="button" className="cmp-link-button" onClick={() => goTo("teams")}>
                {o("viewAll")}
              </button>
            }
          >
            {team.isLoading ? (
              <SkeletonBlock />
            ) : derivedTeams.length ? (
              <HBars
                rows={derivedTeams.map((item) => ({ key: item.id ?? item.name, label: item.name === "unassigned" ? o("unassigned") : item.name, values: [item.closed] }))}
                series={[{ label: t("reportsUi.teams.closed"), color: SERIES_COLORS.secondary }]}
                emptyLabel={o("noAgents")}
                limit={5}
              />
            ) : (
              <p className="cmp-empty-inline">{o("noTeams")}</p>
            )}
          </Card>
        )}
        {perms.includes("campaigns.view") && (
          <Card
            title={o("campaigns")}
            actions={
              <button type="button" className="cmp-link-button" onClick={() => goTo("campaigns", "results")}>
                {o("viewAll")}
              </button>
            }
          >
            {campaigns.isLoading ? (
              <SkeletonBlock />
            ) : campaigns.isError ? (
              <ErrorState error={campaigns.error} onRetry={() => void campaigns.refetch()} />
            ) : (
              <StatList
                items={[
                  { label: t("campaignsUi.kpi.totalCampaigns"), value: formatNumber(campaigns.data?.campaigns) },
                  { label: t("campaignsUi.kpi.messagesSent"), value: formatNumber(campaigns.data?.sent) },
                  { label: t("campaignsUi.kpi.deliveryRate"), value: formatRate(campaigns.data?.delivery_rate), tip: t("campaignsUi.kpi.tipDelivery") },
                  { label: t("campaignsUi.kpi.readRate"), value: formatRate(campaigns.data?.read_rate), tip: t("campaignsUi.kpi.tipRead") },
                  { label: t("reportsUi.campaigns.failed"), value: formatNumber(campaigns.data?.failed) }
                ]}
              />
            )}
          </Card>
        )}
      </div>
    </div>
  );
}

function ChannelMiniList({ report, loading }: { report?: WhatsappReport; loading: boolean }) {
  const { t } = useTranslation();
  const statusLabel = useAccountStatusLabel();
  if (loading) return <SkeletonBlock />;
  const accounts = report?.accounts ?? [];
  if (!accounts.length) return <p className="cmp-empty-inline">{t("reportsUi.overview.noChannels")}</p>;
  return (
    <ul className="rp-mini-list">
      {accounts.slice(0, 5).map((account) => (
        <li key={account.id}>
          <span className="rp-mini-main">
            <strong dir="ltr">{account.display_phone_number || "—"}</strong>
            <small>{account.verified_name || "—"}</small>
          </span>
          <Badge tone={accountTone(account.status)}>{statusLabel(account.status)}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function ConversationsStatusView({ days, filters, timeZone, perms, goTo }: ViewProps) {
  const { t } = useTranslation();
  const c = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.conversations.${key}`, opts);
  const o = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.overview.${key}`, opts);
  const scoped = useMemo(() => scopeParams(filters, days, timeZone), [filters, days, timeZone]);
  const report = useReport<ConversationsReport>("/reports/conversations", scoped);
  const team = useReport<TeamReport>("/reports/team", scoped);
  const [selected, setSelected] = useState<ConversationsReport["sla_breaches"][number] | null>(null);
  const s = report.data?.summary;
  const sla = team.data?.summary;
  const minutes = report.data?.sla_target_minutes ?? 15;

  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;

  const columns: Column<ConversationsReport["sla_breaches"][number]>[] = [
    { id: "name", label: t("reportsUi.contacts.name"), primary: true, render: (row) => row.display_name || "—", sort: (row) => row.display_name ?? "" },
    { id: "phone", label: t("reportsUi.contacts.phone"), render: (row) => <span dir="ltr">{row.phone}</span> },
    { id: "status", label: t("reportsUi.channels.status"), render: (row) => <ConversationStatus status={row.status} /> },
    { id: "waiting", label: c("waiting"), num: true, render: (row) => formatMinutes(row.waiting_minutes), sort: (row) => row.waiting_minutes ?? null },
    { id: "created", label: c("created"), render: (row) => formatDateTime(row.created_at), sort: (row) => row.created_at ?? "" }
  ];

  return (
    <div className="rp-view">
      <ReportFlow
        days={days}
        filters={filters}
        timeZone={timeZone}
        perms={perms}
        analyzeHref={serviceAnalyticsHref(filters, timeZone, "service", "conversations")}
        analyzeLabel={t("reportsUi.flow.analyzeConversations")}
      />
      <KpiGrid columns={4}>
        <Kpi icon="reply" tone="teal" label={o("conversationsInPeriod")} tip={o("conversationsInPeriodTip")} value={s?.created_in_period} loading={report.isLoading} />
        <Kpi icon="open" tone="blue" label={o("open")} tip={o("openTip")} value={s?.open} loading={report.isLoading} />
        <Kpi icon="pause" tone="amber" label={o("pending")} tip={o("pendingTip")} value={s?.pending} loading={report.isLoading} />
        <Kpi icon="check" tone="green" label={o("closed")} tip={o("closedTip")} value={s?.closed} loading={report.isLoading} />
        <Kpi icon="clock" tone="purple" label={o("firstResponse")} tip={o("firstResponseTip")} value={sla ? sla.first_response_avg_minutes : undefined} display={formatMinutes} loading={team.isLoading} />
        <Kpi icon="flag" tone="slate" label={o("resolution")} tip={o("resolutionTip")} value={sla ? sla.resolution_avg_minutes : undefined} display={formatMinutes} loading={team.isLoading} />
        <Kpi icon="checks" tone="cyan" label={o("slaCompliance")} tip={o("slaComplianceTip", { minutes })} value={sla ? sla.sla_compliance_pct : undefined} display={formatPercent} loading={team.isLoading} />
        <Kpi icon="alert" tone="red" label={o("slaBreaches")} tip={o("slaBreachesTip", { minutes })} value={s?.sla_breaches} loading={report.isLoading} />
      </KpiGrid>

      <div className="rp-grid rp-grid-side">
        <Card title={c("statusChart")} tip={c("statusChartTip")}>
          {report.isLoading ? (
            <SkeletonBlock />
          ) : (
            <Donut
              slices={[
                { key: "open", label: o("open"), value: s?.open ?? 0, color: SERIES_COLORS.secondary },
                { key: "pending", label: o("pending"), value: s?.pending ?? 0, color: SERIES_COLORS.warn },
                { key: "closed", label: o("closed"), value: s?.closed ?? 0, color: SERIES_COLORS.good }
              ]}
              centerLabel={t("reportsUi.tabs.conversations")}
              emptyLabel={t("reportsUi.state.emptyNow")}
            />
          )}
        </Card>
        <Card
          title={c("breaches", { minutes })}
          tip={t("reportsUi.state.fullPeriod")}
          actions={
            <Link to="/inbox?filter=waiting&needs_reply=1&sla_breached=1" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
              <CIcon name="open" size={14} />
              <span className="cmp-btn-text">{c("openAllInbox")}</span>
            </Link>
          }
          flush
        >
          <DataTable
            rows={report.data?.sla_breaches ?? []}
            columns={columns}
            rowKey={(row) => row.conversation_id}
            searchText={(row) => `${row.display_name ?? ""} ${row.phone}`}
            onRowClick={setSelected}
            loading={report.isLoading}
            emptyLabel={t("reportsUi.state.empty")}
          />
        </Card>
      </div>

      <button type="button" className="rp-crosslink" onClick={() => goTo("conversations", "engagement")}>
        <CIcon name="users" size={15} />
        {t("reportsUi.views.engagement")}
        <CIcon name="chevronLeft" size={14} className="cmp-flip-ltr" />
      </button>

      {selected && (
        <Drawer
          title={selected.display_name || selected.phone}
          subtitle={<ConversationStatus status={selected.status} />}
          icon="reply"
          onClose={() => setSelected(null)}
          footer={
            <Link to={`/inbox?conversation=${selected.conversation_id}`} className="cmp-btn cmp-btn-primary">
              <CIcon name="open" size={15} />
              {c("openInbox")}
            </Link>
          }
        >
          <StatList
            items={[
              { label: t("reportsUi.contacts.phone"), value: <span dir="ltr">{selected.phone}</span> },
              { label: t("reportsUi.contacts.email"), value: selected.email || "—" },
              { label: c("waiting"), value: formatMinutes(selected.waiting_minutes), tip: o("slaBreachesTip", { minutes }) },
              { label: c("created"), value: formatDateTime(selected.created_at) }
            ]}
          />
        </Drawer>
      )}
    </div>
  );
}

function ConversationStatus({ status }: { status?: string | null }) {
  const { t } = useTranslation();
  if (!status) return <>—</>;
  const tone = status === "open" ? "blue" : status === "pending" ? "amber" : status === "closed" ? "green" : "gray";
  const label = status === "open" ? t("reportsUi.overview.open") : status === "pending" ? t("reportsUi.overview.pending") : status === "closed" ? t("reportsUi.overview.closed") : status;
  return <Badge tone={tone}>{label}</Badge>;
}

type EngagementReport = {
  summary: { two_way_engaged: number; waiting_team_reply: number; waiting_customer_reply: number; no_interaction: number };
  two_way_engaged: ContactRow[];
  waiting_team_reply: ContactRow[];
  waiting_customer_reply: ContactRow[];
  no_interaction: ContactRow[];
};

const ENGAGEMENT_KEYS = [
  { key: "waiting_team_reply", label: "waitingTeam", color: SERIES_COLORS.warn, icon: "clock", tone: "amber" },
  { key: "waiting_customer_reply", label: "waitingCustomer", color: SERIES_COLORS.secondary, icon: "send", tone: "blue" },
  { key: "two_way_engaged", label: "twoWay", color: SERIES_COLORS.good, icon: "reply", tone: "green" },
  { key: "no_interaction", label: "noInteraction", color: SERIES_COLORS.muted, icon: "user", tone: "slate" }
] as const;

export function contactColumns(t: (key: string) => string, options: { lastMessage?: boolean } = {}): Column<ContactRow>[] {
  return [
    { id: "name", label: t("reportsUi.contacts.name"), primary: true, render: (row) => row.display_name || "—", sort: (row) => row.display_name ?? "" },
    { id: "phone", label: t("reportsUi.contacts.phone"), render: (row) => <span dir="ltr">{row.phone}</span>, sort: (row) => row.phone },
    { id: "email", label: t("reportsUi.contacts.email"), render: (row) => <span dir="ltr">{row.email || "—"}</span> },
    ...(options.lastMessage
      ? [{ id: "last", label: t("reportsUi.contacts.lastMessage"), render: (row: ContactRow) => formatDateTime(row.last_message_at), sort: (row: ContactRow) => row.last_message_at ?? "" }]
      : []),
    { id: "created", label: t("reportsUi.contacts.createdAt"), render: (row) => formatDateTime(row.created_at), sort: (row) => row.created_at ?? "" }
  ];
}

export function EngagementView({ days }: ViewProps) {
  const { t } = useTranslation();
  const c = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.conversations.${key}`, opts);
  const report = useReport<EngagementReport>("/reports/engagement", { days });
  const [list, setList] = useState<(typeof ENGAGEMENT_KEYS)[number]["key"]>("waiting_team_reply");
  const s = report.data?.summary;
  const active = ENGAGEMENT_KEYS.find((item) => item.key === list) ?? ENGAGEMENT_KEYS[0];

  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;

  return (
    <div className="rp-view">
      <KpiGrid columns={4}>
        {ENGAGEMENT_KEYS.map((item) => (
          <Kpi key={item.key} icon={item.icon} tone={item.tone} label={c(item.label)} value={s?.[item.key]} loading={report.isLoading} onClick={() => setList(item.key)} />
        ))}
      </KpiGrid>
      <div className="rp-grid rp-grid-side">
        <Card title={c("engagementChart")} tip={c("engagementTip")}>
          {report.isLoading ? (
            <SkeletonBlock />
          ) : (
            <HBars
              rows={ENGAGEMENT_KEYS.map((item) => ({ key: item.key, label: c(item.label), values: [s?.[item.key] ?? 0], onClick: () => setList(item.key) }))}
              series={[{ label: t("reportsUi.contacts.count"), color: SERIES_COLORS.primary }]}
              emptyLabel={t("reportsUi.state.empty")}
            />
          )}
        </Card>
        <Card
          title={c("listOf", { name: c(active.label) })}
          tip={c("listCap", { count: 50 })}
          actions={
            <div className="cmp-segmented rp-segmented-sm" role="group">
              {ENGAGEMENT_KEYS.map((item) => (
                <button key={item.key} type="button" className={list === item.key ? "is-active" : ""} onClick={() => setList(item.key)}>
                  {c(item.label)}
                </button>
              ))}
            </div>
          }
          flush
        >
          <DataTable
            rows={report.data?.[list] ?? []}
            columns={contactColumns(t)}
            rowKey={(row) => row.id}
            searchText={(row) => `${row.display_name ?? ""} ${row.phone} ${row.email ?? ""}`}
            loading={report.isLoading}
            emptyLabel={t("reportsUi.state.empty")}
          />
        </Card>
      </div>
    </div>
  );
}

export function AgentsView({ days, filters, timeZone, perms }: ViewProps) {
  const { t } = useTranslation();
  const a = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.agents.${key}`, opts);
  const roleLabel = useRoleLabel();
  const scoped = useMemo(() => scopeParams(filters, days, timeZone), [filters, days, timeZone]);
  const report = useReport<TeamReport>("/reports/team", scoped);
  const [selected, setSelected] = useState<AgentRow | null>(null);
  const s = report.data?.summary;
  const agents = report.data?.agents ?? [];
  const minutes = s?.sla_target_first_response_minutes ?? 15;
  const ranked = useMemo(() => [...agents].sort((x, y) => y.closed_conversations + y.open_conversations - (x.closed_conversations + x.open_conversations)), [agents]);

  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;

  const columns: Column<AgentRow>[] = [
    { id: "name", label: a("member"), primary: true, render: (row) => <AgentName row={row} />, sort: (row) => row.user_name },
    { id: "role", label: a("role"), render: (row) => roleLabel(row.role), sort: (row) => row.role },
    { id: "open", label: a("openConv"), num: true, render: (row) => formatNumber(row.open_conversations), sort: (row) => row.open_conversations },
    { id: "closed", label: a("closedConv"), num: true, render: (row) => formatNumber(row.closed_conversations), sort: (row) => row.closed_conversations },
    { id: "first", label: a("firstResponse"), num: true, render: (row) => formatMinutes(row.first_response_avg_minutes), sort: (row) => row.first_response_avg_minutes },
    { id: "sla", label: a("sla"), num: true, render: (row) => formatPercent(row.sla_compliance_pct), sort: (row) => row.sla_compliance_pct },
    { id: "csat", label: "CSAT", num: true, render: (row) => (row.csat_average == null ? "—" : `${formatNumber(row.csat_average)} (${formatNumber(row.csat_count)})`), sort: (row) => row.csat_average },
    { id: "deals", label: a("deals"), num: true, render: (row) => formatNumber(row.deals_won), sort: (row) => row.deals_won }
  ];

  return (
    <div className="rp-view">
      <ReportFlow
        days={days}
        filters={filters}
        timeZone={timeZone}
        perms={perms}
        analyzeHref={serviceAnalyticsHref(filters, timeZone, "service", "team")}
        analyzeLabel={t("reportsUi.flow.analyzeTeam")}
      />
      <KpiGrid columns={5}>
        <Kpi icon="clock" tone="purple" label={a("firstResponse")} tip={t("reportsUi.overview.firstResponseTip")} value={s ? s.first_response_avg_minutes : undefined} display={formatMinutes} loading={report.isLoading} />
        <Kpi icon="flag" tone="slate" label={a("resolution")} tip={t("reportsUi.overview.resolutionTip")} value={s ? s.resolution_avg_minutes : undefined} display={formatMinutes} loading={report.isLoading} />
        <Kpi icon="checks" tone="cyan" label={a("slaCompliance")} tip={t("reportsUi.overview.slaComplianceTip", { minutes })} value={s ? s.sla_compliance_pct : undefined} display={formatPercent} loading={report.isLoading} />
        <Kpi icon="reply" tone="green" label={a("csat")} value={s ? s.csat?.average_score ?? null : undefined} hint={s ? a("csatHint", { count: formatNumber(s.csat?.total_ratings ?? 0) }) : undefined} loading={report.isLoading} />
        <Kpi icon="alert" tone="red" label={a("breachesOpen")} tip={a("breachesOpenTip", { minutes })} value={s?.sla_breaches_open} loading={report.isLoading} />
      </KpiGrid>
      <div className="rp-grid rp-grid-side">
        <Card title={a("chart")} tip={a("chartTip")}>
          {report.isLoading ? (
            <SkeletonBlock />
          ) : (
            <HBars
              rows={ranked.map((row) => ({ key: row.membership_id, label: row.user_name, values: [row.open_conversations, row.closed_conversations], onClick: () => setSelected(row) }))}
              series={[
                { label: a("openConv"), color: SERIES_COLORS.secondary },
                { label: a("closedConv"), color: SERIES_COLORS.primary }
              ]}
              emptyLabel={t("reportsUi.overview.noAgents")}
            />
          )}
        </Card>
        <Card title={t("reportsUi.views.performance")} flush>
          <DataTable
            rows={agents}
            columns={columns}
            rowKey={(row) => row.membership_id}
            searchText={(row) => `${row.user_name} ${roleLabel(row.role)}`}
            onRowClick={setSelected}
            loading={report.isLoading}
            emptyLabel={t("reportsUi.overview.noAgents")}
          />
        </Card>
      </div>
      {selected && <AgentDrawer agent={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function AgentName({ row }: { row: AgentRow }) {
  return (
    <span className="rp-person">
      <span className="rp-avatar">{row.user_name.trim().slice(0, 1).toUpperCase() || "?"}</span>
      {row.user_name}
    </span>
  );
}

function AgentDrawer({ agent, onClose }: { agent: AgentRow; onClose: () => void }) {
  const { t } = useTranslation();
  const a = (key: string) => t(`reportsUi.agents.${key}`);
  const roleLabel = useRoleLabel();
  return (
    <Drawer
      title={agent.user_name}
      subtitle={<Badge tone="teal">{roleLabel(agent.role)}</Badge>}
      icon="user"
      onClose={onClose}
      footer={
        <Link to="/inbox" className="cmp-btn cmp-btn-ghost">
          <CIcon name="open" size={15} />
          {t("reportsUi.conversations.openAllInbox")}
        </Link>
      }
    >
      <StatList
        items={[
          { label: a("openConv"), value: formatNumber(agent.open_conversations) },
          { label: a("closedConv"), value: formatNumber(agent.closed_conversations) },
          { label: a("firstResponse"), value: formatMinutes(agent.first_response_avg_minutes), tip: t("reportsUi.overview.firstResponseTip") },
          { label: a("sla"), value: formatPercent(agent.sla_compliance_pct) },
          { label: a("csat"), value: agent.csat_average == null ? "—" : formatNumber(agent.csat_average) },
          { label: a("csatCount"), value: formatNumber(agent.csat_count) },
          { label: a("deals"), value: formatNumber(agent.deals_won) }
        ]}
      />
    </Drawer>
  );
}

type AuditReport = {
  summary: { total_events: number; unique_actions: number };
  by_action: { action: string; count: number }[];
  events: { id: string; action: string; resource_type: string; actor_name: string | null; created_at: string | null }[];
};

export function AuditView({ days }: ViewProps) {
  const { t } = useTranslation();
  const a = (key: string) => t(`reportsUi.agents.audit.${key}`);
  const report = useReport<AuditReport>("/reports/audit", { days });
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const columns: Column<AuditReport["events"][number]>[] = [
    { id: "action", label: a("action"), primary: true, render: (row) => <code dir="ltr">{row.action}</code>, sort: (row) => row.action },
    { id: "resource", label: a("resource"), render: (row) => row.resource_type, sort: (row) => row.resource_type },
    { id: "actor", label: a("actor"), render: (row) => row.actor_name || "—", sort: (row) => row.actor_name ?? "" },
    { id: "at", label: a("at"), render: (row) => formatDateTime(row.created_at), sort: (row) => row.created_at ?? "" }
  ];
  return (
    <div className="rp-view">
      <KpiGrid columns={2}>
        <Kpi icon="file" tone="slate" label={a("total")} value={report.data?.summary.total_events} loading={report.isLoading} />
        <Kpi icon="layers" tone="purple" label={a("unique")} value={report.data?.summary.unique_actions} loading={report.isLoading} />
      </KpiGrid>
      <div className="rp-grid rp-grid-side">
        <Card title={a("chart")}>
          <HBars
            rows={(report.data?.by_action ?? []).map((item) => ({ key: item.action, label: item.action, values: [item.count] }))}
            series={[{ label: a("total"), color: SERIES_COLORS.purple }]}
            emptyLabel={t("reportsUi.state.empty")}
          />
        </Card>
        <Card title={t("reportsUi.views.audit")} flush>
          <DataTable
            rows={report.data?.events ?? []}
            columns={columns}
            rowKey={(row) => row.id}
            searchText={(row) => `${row.action} ${row.resource_type} ${row.actor_name ?? ""}`}
            loading={report.isLoading}
            emptyLabel={t("reportsUi.state.empty")}
          />
        </Card>
      </div>
    </div>
  );
}

export function TeamsView({ days, filters, timeZone, perms }: ViewProps) {
  const { t } = useTranslation();
  const tm = (key: string) => t(`reportsUi.teams.${key}`);
  const scoped = useMemo(() => scopeParams(filters, days, timeZone), [filters, days, timeZone]);
  const report = useReport<TeamReport>("/reports/team", scoped);
  const [selected, setSelected] = useState<ServerTeam | null>(null);
  const derived = (report.data?.teams ?? []).map((team) => ({ ...team, id: team.id ?? "unassigned", name: team.name === "unassigned" ? tm("unassigned") : team.name }));
  const loading = report.isLoading;

  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const flow = (
    <ReportFlow
      days={days}
      filters={filters}
      timeZone={timeZone}
      perms={perms}
      analyzeHref={serviceAnalyticsHref(filters, timeZone, "service", "team")}
      analyzeLabel={t("reportsUi.flow.analyzeTeam")}
    />
  );
  if (!loading && !derived.length) {
    return (
      <div className="rp-view">
        {flow}
      <EmptyState
        icon="users"
        title={tm("noTeams")}
        action={
          <Link to="/assignments" className="cmp-btn cmp-btn-primary cmp-btn-sm">
            {tm("manage")}
          </Link>
        }
      />
      </div>
    );
  }

  const columns: Column<(typeof derived)[number]>[] = [
    { id: "name", label: tm("team"), primary: true, render: (row) => row.name, sort: (row) => row.name },
    { id: "members", label: tm("members"), num: true, render: (row) => formatNumber(row.members.length), sort: (row) => row.members.length },
    { id: "open", label: tm("open"), num: true, render: (row) => formatNumber(row.open), sort: (row) => row.open },
    { id: "closed", label: tm("closed"), num: true, render: (row) => formatNumber(row.closed), sort: (row) => row.closed },
    { id: "deals", label: tm("deals"), num: true, render: (row) => formatNumber(row.deals), sort: (row) => row.deals }
  ];

  return (
    <div className="rp-view">
      {flow}
      <KpiGrid columns={4}>
        <Kpi icon="users" tone="teal" label={tm("teams")} value={loading ? undefined : derived.length} loading={loading} />
        <Kpi icon="user" tone="cyan" label={tm("members")} value={loading ? undefined : new Set(derived.flatMap((team) => team.members.map((m) => m.membership_id))).size} loading={loading} />
        <Kpi icon="open" tone="blue" label={tm("open")} value={loading ? undefined : derived.reduce((sum, team) => sum + team.open, 0)} loading={loading} tip={tm("basis")} />
        <Kpi icon="check" tone="green" label={tm("closed")} value={loading ? undefined : derived.reduce((sum, team) => sum + team.closed, 0)} loading={loading} tip={tm("basis")} />
      </KpiGrid>
      <Note>{tm("basis")}</Note>
      <div className="rp-grid rp-grid-side">
        <Card title={tm("chart")}>
          {loading ? (
            <SkeletonBlock />
          ) : (
            <HBars
              rows={derived.map((team) => ({ key: team.id, label: team.name, values: [team.open, team.closed], onClick: () => setSelected(team) }))}
              series={[
                { label: tm("open"), color: SERIES_COLORS.secondary },
                { label: tm("closed"), color: SERIES_COLORS.primary }
              ]}
              emptyLabel={t("reportsUi.state.empty")}
            />
          )}
        </Card>
        <Card title={t("reportsUi.tabs.teams")} flush>
          <DataTable rows={derived} columns={columns} rowKey={(row) => row.id} searchText={(row) => row.name} onRowClick={setSelected} loading={loading} emptyLabel={tm("noTeams")} />
        </Card>
      </div>
      {selected && (
        <Drawer title={selected.name} subtitle={<Badge tone="teal">{`${tm("members")}: ${formatNumber(selected.members.length)}`}</Badge>} icon="users" onClose={() => setSelected(null)}>
          <StatList
            items={[
              { label: tm("open"), value: formatNumber(selected.open) },
              { label: tm("closed"), value: formatNumber(selected.closed) },
              { label: tm("deals"), value: formatNumber(selected.deals) }
            ]}
          />
          <section className="cmp-drawer-section">
            <h4>{tm("members")}</h4>
            {selected.members.length ? (
              <HBars
                rows={selected.members.map((agent) => ({ key: agent.membership_id, label: agent.user_name, values: [agent.open_conversations, agent.closed_conversations] }))}
                series={[
                  { label: t("reportsUi.agents.openConv"), color: SERIES_COLORS.secondary },
                  { label: t("reportsUi.agents.closedConv"), color: SERIES_COLORS.primary }
                ]}
                emptyLabel={tm("noMembers")}
                limit={50}
              />
            ) : (
              <p className="cmp-empty-inline">{tm("noMembers")}</p>
            )}
          </section>
        </Drawer>
      )}
    </div>
  );
}
