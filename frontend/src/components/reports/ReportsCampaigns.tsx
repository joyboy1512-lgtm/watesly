import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { formatApiError } from "../../lib/api";
import { percentChange, previousRange, resolveRange, rollingPresetForDays, type ReportFilters } from "../../lib/reportsHelpers";
import { toastStore } from "../../stores/toast";
import { campaignAnalyticsApi, campaignKeys, type CampaignRow, type ChartInterval, type SortField } from "../campaigns/campaignAnalytics";
import { CampaignPerformanceChart, CampaignStatusChart } from "../campaigns/CampaignCharts";
import CampaignDetailsDrawer, { type DrawerTab } from "../campaigns/CampaignDetailsDrawer";
import { CIcon } from "../campaigns/CampaignIcons";
import CampaignKpiCards from "../campaigns/CampaignKpiCards";
import type { CampaignActionId } from "../campaigns/campaignActions";
import { STATUS_META, formatDate, formatNumber, formatRate, statusLabel } from "../campaigns/campaignUi";
import { Card, DataTable, Delta, ErrorState, Kpi, KpiGrid, Note, StatList, formatPercent, type Column } from "./ReportsKit";
import { scopeParams, useReport, workspaceBounds, type ViewProps } from "./reportsData";

type ParamValue = string | number | string[] | undefined;

export function campaignParams(filters: ReportFilters, timeZone: string, range = resolveRange(filters, timeZone)): Record<string, ParamValue> {
  const params: Record<string, ParamValue> = { archive: "active" };
  if (range.from) params.date_from = range.from;
  if (range.to) params.date_to = range.to;
  if (filters.channelId) params.whatsapp_account_id = [filters.channelId];
  if (filters.campaignStatus) params.status = [filters.campaignStatus];
  if (filters.campaignSearch.trim()) params.search = filters.campaignSearch.trim();
  return params;
}

const PAGE_SIZE = 10;
const READ_ONLY = { canCreate: false, canApprove: false };

type FlowStep = { key: string; count: number | null; rate: number | null; basis: string; available: boolean };
type CampaignFlow = {
  name: string | null;
  campaigns: number;
  deals_won: number;
  steps: FlowStep[];
  similar: { id: string; name: string; sent: number; delivery_rate: number | null; read_rate: number | null }[];
  similar_reason: string | null;
};

function analyzeHref(
  id: string,
  range: { from: string | null; to: string | null },
  channelId?: string | null,
  whatsappAccountId?: string | null
) {
  const params = new URLSearchParams({ tab: "campaigns", campaign: id, focus: "read" });
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  if (channelId) params.set("channel", channelId);
  if (whatsappAccountId) params.set("wa", whatsappAccountId);
  return `/analytics?${params.toString()}`;
}

function CampaignPath({ flow, loading }: { flow?: CampaignFlow; loading: boolean }) {
  const { t } = useTranslation();
  const f = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.flow.${key}`, opts);
  if (loading) return <div className="cmp-skel cmp-skel-line" />;
  if (!flow) return null;
  return (
    <Card title={flow.name ? f("campaignOne", { name: flow.name }) : f("campaignFunnel")}>
      <ol className="rp-funnel">
        {flow.steps.map((step) => (
          <li key={step.key}>
            <div>
              <strong>{f(`steps.${step.key}`)}</strong>
              <small>{f(`bases.${step.basis}`)}</small>
            </div>
            <div>
              {step.available ? <strong>{formatNumber(step.count)}</strong> : <strong>{f("unavailable")}</strong>}
              {step.rate != null && <small>{formatRate(step.rate)}</small>}
            </div>
          </li>
        ))}
      </ol>
      <p className="rp-muted">{f("wonDeals", { count: flow.deals_won })}</p>
      {flow.similar.length > 0 ? (
        <>
          <p className="rp-muted">{f("similarBasis")}</p>
          <ul className="rp-funnel">
            {flow.similar.map((item) => (
              <li key={item.id}>
                <span>{item.name}</span>
                <small>
                  {formatNumber(item.sent)} · {formatRate(item.read_rate)}
                </small>
              </li>
            ))}
          </ul>
        </>
      ) : flow.similar_reason ? (
        <Note>{f("similarMissing")}</Note>
      ) : null}
    </Card>
  );
}

export function CampaignResultsView({ days, filters, timeZone, patchFilters, onTimeZone }: ViewProps & { patchFilters: (patch: Partial<ReportFilters>) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const c = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.campaigns.${key}`, opts);
  const range = useMemo(() => resolveRange(filters, timeZone), [filters, timeZone]);
  const base = useMemo(() => campaignParams(filters, timeZone, range), [filters, timeZone, range]);
  const statusParams = useMemo(() => {
    const next = { ...base };
    delete next.status;
    return next;
  }, [base]);
  const prev = useMemo(() => previousRange(range), [range]);
  const prevParams = useMemo(() => (prev ? campaignParams(filters, timeZone, prev) : null), [filters, timeZone, prev]);

  const [interval, setInterval] = useState<ChartInterval>("day");
  const [hiddenSeries, setHiddenSeries] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortField>("created_at");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [drawer, setDrawer] = useState<{ id: string; tab: DrawerTab } | null>(null);
  const requestedCampaign = searchParams.get("campaign");
  useEffect(() => {
    if (requestedCampaign) setDrawer({ id: requestedCampaign, tab: "overview" });
  }, [requestedCampaign]);

  useEffect(() => setPage(1), [base, sort, order]);

  const common = { staleTime: 30_000, refetchOnWindowFocus: false, placeholderData: keepPreviousData } as const;
  const summary = useQuery({ queryKey: campaignKeys.summary(base), queryFn: ({ signal }) => campaignAnalyticsApi.summary(base, signal), ...common });
  const statusSummary = useQuery({
    queryKey: campaignKeys.summary(statusParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.summary(statusParams, signal),
    enabled: Boolean(filters.campaignStatus),
    ...common
  });
  const previous = useQuery({
    queryKey: campaignKeys.summary(prevParams ?? {}),
    queryFn: ({ signal }) => campaignAnalyticsApi.summary(prevParams ?? {}, signal),
    enabled: filters.compare && Boolean(prevParams),
    ...common
  });
  const performanceParams = useMemo(() => ({ ...base, interval }), [base, interval]);
  const performance = useQuery({ queryKey: campaignKeys.performance(performanceParams), queryFn: ({ signal }) => campaignAnalyticsApi.performance(performanceParams, signal), ...common });
  const listParams = useMemo(() => ({ ...base, page, page_size: PAGE_SIZE, sort, order }), [base, page, sort, order]);
  const list = useQuery({ queryKey: campaignKeys.list(listParams), queryFn: ({ signal }) => campaignAnalyticsApi.list(listParams, signal), ...common });

  const reportedZone = summary.data?.timezone;
  useEffect(() => {
    if (reportedZone && reportedZone !== timeZone) onTimeZone?.(reportedZone);
  }, [reportedZone, timeZone, onTimeZone]);

  const chartSummary = filters.campaignStatus ? statusSummary.data : summary.data;
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const onSort = (field: SortField) => {
    if (field === sort) setOrder((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSort(field);
      setOrder(field === "name" ? "asc" : "desc");
    }
  };

  const onAction = (action: CampaignActionId, row: CampaignRow) => {
    if (action === "details") setDrawer({ id: row.id, tab: "overview" });
    else if (action === "preview") setDrawer({ id: row.id, tab: "message" });
    else if (action === "report") navigate(`/campaigns?report=${row.id}`);
    else if (action === "exportRecipients") {
      campaignAnalyticsApi.exportRecipients(row.id, "xlsx").catch((error) => toastStore.getState().show(formatApiError(error, t("reportsUi.export.failed")), "error"));
    }
  };

  const sortHead = (field: SortField, label: string, num = true) => (
    <th className={num ? "is-num" : undefined} aria-sort={sort === field ? (order === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" className="rp-th-sort" onClick={() => onSort(field)}>
        {label}
        {sort === field && <CIcon name={order === "asc" ? "chevronUp" : "chevronDown"} size={12} />}
      </button>
    </th>
  );

  const storyParams = useMemo(
    () => ({
      ...scopeParams({ ...filters, preset: "custom", dateFrom: range.from ?? "", dateTo: range.to ?? "", channelId: "", teamId: "", memberId: "" }, days, timeZone),
      ...(range.from && range.to ? workspaceBounds(range.from, range.to, timeZone) : {}),
      ...(filters.channelId ? { whatsapp_account_id: filters.channelId } : {}),
      ...(drawer ? { campaign_id: drawer.id } : {})
    }),
    [filters, range.from, range.to, days, timeZone, drawer]
  );
  const story = useReport<CampaignFlow>("/reports/flow/campaign", storyParams);
  const cur = summary.data;
  const old = previous.data;
  const comparison = filters.compare && prev && (
    <Card title={c("compare", { range: `${formatDate(prev.from)} – ${formatDate(prev.to)}` })}>
      {previous.isLoading || !cur ? (
        <div className="cmp-skel cmp-skel-line" />
      ) : (
        <div className="rp-compare">
          {[
            { label: t("campaignsUi.kpi.totalCampaigns"), now: cur.campaigns, before: old?.campaigns },
            { label: t("campaignsUi.kpi.messagesSent"), now: cur.sent, before: old?.sent },
            { label: c("delivered"), now: cur.delivered, before: old?.delivered },
            { label: c("read"), now: cur.read, before: old?.read },
            { label: c("failed"), now: cur.failed, before: old?.failed, inverse: true }
          ].map((item) => (
            <div key={item.label} className="rp-compare-item">
              <span>{item.label}</span>
              <strong>{formatNumber(item.now)}</strong>
              <small>
                {formatNumber(item.before)} · <Delta value={percentChange(item.now, item.before)} inverse={item.inverse} />
              </small>
            </div>
          ))}
          {[
            { label: t("campaignsUi.kpi.deliveryRate"), now: cur.delivery_rate, before: old?.delivery_rate },
            { label: t("campaignsUi.kpi.readRate"), now: cur.read_rate, before: old?.read_rate }
          ].map((item) => (
            <div key={item.label} className="rp-compare-item">
              <span>{item.label}</span>
              <strong>{formatRate(item.now)}</strong>
              <small>{formatRate(item.before)}</small>
            </div>
          ))}
        </div>
      )}
    </Card>
  );

  return (
    <div className="rp-view">
      <CampaignKpiCards
        summary={summary.data}
        loading={summary.isLoading}
        error={summary.isError}
        onRetry={() => void summary.refetch()}
        onShowAll={() => patchFilters({ campaignStatus: "" })}
      />
      <Note>{c("basis")}</Note>
      <CampaignPath flow={story.data} loading={story.isLoading} />
      {comparison}
      <div className="cmp-analytics-grid">
        <CampaignStatusChart
          summary={chartSummary}
          loading={filters.campaignStatus ? statusSummary.isLoading : summary.isLoading}
          activeStatuses={filters.campaignStatus ? [filters.campaignStatus] : []}
          onSelectStatus={(status) => patchFilters({ campaignStatus: filters.campaignStatus === status ? "" : status })}
        />
        <CampaignPerformanceChart
          series={performance.data}
          loading={performance.isLoading}
          error={performance.isError}
          interval={interval}
          onIntervalChange={setInterval}
          hiddenSeries={hiddenSeries}
          onToggleSeries={(key) => setHiddenSeries((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]))}
          onRetry={() => void performance.refetch()}
        />
      </div>
      <Card
        title={c("list")}
        flush
        actions={
          <Link to="/campaigns" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
            <CIcon name="open" size={14} />
            <span className="cmp-btn-text">{c("openCampaigns")}</span>
          </Link>
        }
      >
        {list.isError && !list.data ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.isLoading ? (
          <div className="rp-table-skeleton">
            {Array.from({ length: 4 }).map((_, index) => (
              <span key={index} className="cmp-skel cmp-skel-line" />
            ))}
          </div>
        ) : !total ? (
          <p className="cmp-empty-inline">{t("campaignsUi.table.emptyFiltered")}</p>
        ) : (
          <>
            <div className="cmp-table-scroll rp-table-scroll">
              <table className="cmp-table">
                <thead>
                  <tr>
                    {sortHead("name", c("name"), false)}
                    {sortHead("status", c("status"), false)}
                    <th>{c("channel")}</th>
                    {sortHead("created_at", c("date"), false)}
                    {sortHead("recipients", c("recipients"))}
                    {sortHead("sent", c("sent"))}
                    {sortHead("delivered", c("delivered"))}
                    {sortHead("read", c("read"))}
                    {sortHead("failed", c("failed"))}
                    <th className="is-num">{c("deliveryRate")}</th>
                    <th className="is-num">{c("readRate")}</th>
                    <th className="rp-col-open" aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {(list.data?.items ?? []).map((row) => (
                    <tr
                      key={row.id}
                      className={`is-clickable${drawer?.id === row.id ? " is-active" : ""}`}
                      tabIndex={0}
                      onClick={() => setDrawer({ id: row.id, tab: "overview" })}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") setDrawer({ id: row.id, tab: "overview" });
                      }}
                    >
                      <td className="rp-cell-primary" data-label={c("name")}>
                        <strong className="rp-campaign-name">{row.name}</strong>
                      </td>
                      <td data-label={c("status")}>
                        <span className={`cmp-status-badge tone-${STATUS_META[row.status]?.tone ?? "gray"}`}>{statusLabel(row.status)}</span>
                      </td>
                      <td data-label={c("channel")}>
                        <span dir="ltr">{row.channel.display_phone_number || row.channel.name || "—"}</span>
                      </td>
                      <td data-label={c("date")}>{formatDate(row.started_at ?? row.scheduled_at ?? row.created_at, timeZone)}</td>
                      <td className="is-num" data-label={c("recipients")}>{formatNumber(row.metrics.recipients)}</td>
                      <td className="is-num" data-label={c("sent")}>{formatNumber(row.metrics.sent)}</td>
                      <td className="is-num" data-label={c("delivered")}>{formatNumber(row.metrics.delivered)}</td>
                      <td className="is-num" data-label={c("read")}>{formatNumber(row.metrics.read)}</td>
                      <td className="is-num" data-label={c("failed")}>{formatNumber(row.metrics.failed)}</td>
                      <td className="is-num" data-label={c("deliveryRate")}>{formatRate(row.metrics.delivery_rate)}</td>
                      <td className="is-num" data-label={c("readRate")}>{formatRate(row.metrics.read_rate)}</td>
                      <td className="rp-col-open" aria-label={t("reportsUi.table.open")}>
                        <Link
                          to={analyzeHref(row.id, range, row.channel.id, row.whatsapp_account_id)}
                          className="cmp-link-button"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {t("reportsUi.flow.analyzeCampaign")}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="cmp-pagination rp-pagination">
              <span className="cmp-range">
                {t("reportsUi.table.range", {
                  from: formatNumber((page - 1) * PAGE_SIZE + 1),
                  to: formatNumber(Math.min(page * PAGE_SIZE, total)),
                  total: formatNumber(total)
                })}
              </span>
              <div className="cmp-pager">
                <button type="button" className="cmp-icon-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label={t("reportsUi.table.previous")}>
                  <CIcon name="chevronRight" size={16} className="cmp-flip-ltr" />
                </button>
                <span className="cmp-page-btn is-active">
                  {formatNumber(page)} / {formatNumber(pages)}
                </span>
                <button type="button" className="cmp-icon-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label={t("reportsUi.table.next")}>
                  <CIcon name="chevronLeft" size={16} className="cmp-flip-ltr" />
                </button>
              </div>
            </div>
          </>
        )}
      </Card>
      {drawer && (
        <CampaignDetailsDrawer
          campaignId={drawer.id}
          tab={drawer.tab}
          onTabChange={(tab) => setDrawer((current) => (current ? { ...current, tab } : current))}
          onClose={() => setDrawer(null)}
          timeZone={timeZone}
          perms={READ_ONLY}
          onAction={onAction}
          onDuplicate={() => undefined}
          onOpenReport={(id) => navigate(`/campaigns?report=${id}`)}
          refetchInterval={false}
        />
      )}
    </div>
  );
}

type RoiReport = {
  attribution_rule: string;
  summary: {
    campaigns: number;
    deals_created: number;
    deals_won: number;
    attributed_won_value: number;
    won_value: number;
    unrecorded_value_count: number;
    roi_blocked_reason: string | null;
    won_deal_ids: string[];
    drilldown_crm?: string;
  };
  recent_won: { id: string; title: string; amount: string | null; currency: string; source: string; amount_recorded?: boolean }[];
};

export function RoiView({ days, filters, timeZone, goTo }: ViewProps) {
  const { t } = useTranslation();
  const c = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.campaigns.${key}`, opts);
  const roi = useReport<RoiReport>("/reports/roi", { days });
  const rangeParams = useMemo(() => {
    return campaignParams({ ...filters, preset: rollingPresetForDays(days), campaignStatus: "", campaignSearch: "" }, timeZone);
  }, [filters, days, timeZone]);
  const funnel = useQuery({
    queryKey: campaignKeys.summary(rangeParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.summary(rangeParams, signal),
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });
  const s = roi.data?.summary;
  const f = funnel.data;
  const wonLink = s?.won_deal_ids?.length ? `/crm?stage=won&ids=${s.won_deal_ids.join(",")}` : s?.drilldown_crm || "/crm?stage=won";
  if (roi.isError) return <ErrorState error={roi.error} onRetry={() => void roi.refetch()} />;
  const columns: Column<RoiReport["recent_won"][number]>[] = [
    { id: "deal", label: c("deal"), primary: true, render: (row) => <Link to={`/crm?stage=won&deal=${row.id}`} className="cmp-link-button">{row.title}</Link>, sort: (row) => row.title },
    {
      id: "value",
      label: c("value"),
      num: true,
      render: (row) => (row.amount == null || row.amount_recorded === false ? c("notRecorded") : `${formatNumber(Number(row.amount))} ${row.currency}`),
      sort: (row) => (row.amount == null ? null : Number(row.amount))
    },
    { id: "source", label: c("source"), render: (row) => row.source || "—" }
  ];
  return (
    <div className="rp-view">
      <KpiGrid columns={4}>
        <Kpi icon="megaphone" tone="teal" label={c("campaignsInPeriod")} value={f?.campaigns} loading={funnel.isLoading} onClick={() => goTo("campaigns", "results")} />
        <Kpi icon="cart" tone="blue" label={c("dealsCreated")} value={s?.deals_created} loading={roi.isLoading} />
        <Kpi icon="check" tone="green" label={c("dealsWon")} value={s?.deals_won} loading={roi.isLoading} />
        <Kpi icon="flag" tone="purple" label={c("wonValue")} tip={c("wonValueTip")} value={s ? Number(s.attributed_won_value ?? s.won_value) : undefined} loading={roi.isLoading} />
      </KpiGrid>
      {s?.roi_blocked_reason && (
        <Note tone="warn">{`${c("costMissing")} ${c("costOptionManual")} ${c("costOptionBilling")}`}</Note>
      )}
      {(s?.unrecorded_value_count ?? 0) > 0 && <Note tone="warn">{c("unrecorded", { count: s?.unrecorded_value_count })}</Note>}
      <div className="rp-grid rp-grid-side">
        <Card title={c("rates")} tip={roi.data?.attribution_rule}>
          <StatList
            items={[
              { label: t("campaignsUi.kpi.messagesSent"), value: formatNumber(f?.sent) },
              { label: c("deliveryOfSent"), value: formatRate(f?.delivery_rate) },
              { label: c("readOfDelivered"), value: formatRate(f?.read_rate) },
              { label: c("dealsCreated"), value: formatNumber(s?.deals_created) },
              { label: c("wonOfDeals"), value: s?.deals_created ? formatPercent(Math.round((s.deals_won / s.deals_created) * 1000) / 10) : "—" }
            ]}
          />
          {roi.data?.attribution_rule && (
            <p className="rp-muted">
              <strong>{c("attributionRule")}: </strong>
              {roi.data.attribution_rule}
            </p>
          )}
        </Card>
        <Card
          title={c("recentWon")}
          flush
          actions={
            <Link to={wonLink} className="cmp-btn cmp-btn-sm cmp-btn-ghost">
              <CIcon name="open" size={14} />
              <span className="cmp-btn-text">{t("reportsUi.sales.openCrm")}</span>
            </Link>
          }
        >
          <DataTable rows={roi.data?.recent_won ?? []} columns={columns} rowKey={(row) => row.id} searchText={(row) => `${row.title} ${row.source}`} loading={roi.isLoading} emptyLabel={t("reportsUi.state.empty")} />
        </Card>
      </div>
    </div>
  );
}
