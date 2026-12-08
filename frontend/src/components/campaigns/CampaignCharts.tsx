import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import type { CampaignSummary, ChartInterval, PerformanceSeries } from "./campaignAnalytics";
import { CAMPAIGN_STATUSES } from "./campaignAnalytics";
import { CIcon } from "./CampaignIcons";
import { CHART_COLORS, STATUS_META, formatChartDate, formatNumber, statusLabel } from "./campaignUi";

export function CampaignStatusChart({
  summary,
  loading,
  activeStatuses,
  onSelectStatus
}: {
  summary?: CampaignSummary;
  loading: boolean;
  activeStatuses: string[];
  onSelectStatus: (status: string) => void;
}) {
  const { t } = useTranslation();
  const data = useMemo(
    () =>
      CAMPAIGN_STATUSES.map((status) => ({
        status,
        value: summary?.status_counts?.[status] ?? 0,
        color: STATUS_META[status].chart
      })),
    [summary]
  );
  const total = summary?.status_counts_total ?? 0;
  const visible = data.filter((item) => item.value > 0);

  return (
    <article className="cmp-card cmp-chart-card cmp-status-chart">
      <header className="cmp-card-head">
        <h3>{t("campaignsUi.charts.byStatus")}</h3>
      </header>
      {loading && !summary ? (
        <div className="cmp-skel cmp-skel-chart" />
      ) : (
        <div className="cmp-donut-wrap">
          <ul className="cmp-donut-legend">
            {data.map((item) => (
              <li key={item.status}>
                <button
                  type="button"
                  className={activeStatuses.includes(item.status) ? "is-active" : ""}
                  onClick={() => onSelectStatus(item.status)}
                  disabled={item.value === 0 && !activeStatuses.includes(item.status)}
                >
                  <span className="cmp-dot" style={{ background: item.color }} />
                  <span className="cmp-legend-label">{statusLabel(item.status)}</span>
                  <strong>{formatNumber(item.value)}</strong>
                </button>
              </li>
            ))}
          </ul>
          <div className="cmp-donut">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={visible.length ? visible : [{ status: "none", value: 1, color: "var(--cmp-line)" }]}
                  dataKey="value"
                  nameKey="status"
                  innerRadius="64%"
                  outerRadius="96%"
                  paddingAngle={visible.length > 1 ? 2 : 0}
                  stroke="none"
                  isAnimationActive={false}
                  onClick={(entry: { status?: string }) => entry?.status && entry.status !== "none" && onSelectStatus(entry.status)}
                >
                  {(visible.length ? visible : [{ status: "none", color: "var(--cmp-line)" }]).map((item) => (
                    <Cell key={item.status} fill={item.color} cursor={item.status === "none" ? "default" : "pointer"} />
                  ))}
                </Pie>
                {visible.length > 0 && (
                  <Tooltip
                    formatter={(value: number, _name: string, item: { payload?: { status?: string } }) => [
                      formatNumber(value),
                      statusLabel(item?.payload?.status ?? "")
                    ]}
                  />
                )}
              </PieChart>
            </ResponsiveContainer>
            <div className="cmp-donut-center">
              <strong>{formatNumber(total)}</strong>
              <span>{total ? t("campaignsUi.charts.campaigns") : t("campaignsUi.charts.noCampaigns")}</span>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

const SERIES = [
  { key: "sent", color: CHART_COLORS.sent },
  { key: "delivered", color: CHART_COLORS.delivered },
  { key: "read", color: CHART_COLORS.read },
  { key: "failed", color: CHART_COLORS.failed }
] as const;

export function CampaignPerformanceChart({
  series,
  loading,
  error,
  interval,
  onIntervalChange,
  hiddenSeries,
  onToggleSeries,
  onRetry
}: {
  series?: PerformanceSeries;
  loading: boolean;
  error: boolean;
  interval: ChartInterval;
  onIntervalChange: (interval: ChartInterval) => void;
  hiddenSeries: string[];
  onToggleSeries: (key: string) => void;
  onRetry: () => void;
}) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language !== "en";
  const points = series?.points ?? [];
  const hasData = points.some((point) => point.sent || point.failed);

  return (
    <article className="cmp-card cmp-chart-card cmp-performance-chart">
      <header className="cmp-card-head">
        <h3>
          {t("campaignsUi.charts.performance")}
          <span className="cmp-tip" data-tip={t("campaignsUi.charts.performanceTip")} tabIndex={0} aria-label={t("campaignsUi.charts.performanceTip")}>
            <CIcon name="info" size={13} />
          </span>
        </h3>
        <div className="cmp-chart-controls">
          <ul className="cmp-series-legend">
            {SERIES.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  className={hiddenSeries.includes(item.key) ? "is-off" : ""}
                  onClick={() => onToggleSeries(item.key)}
                  aria-pressed={!hiddenSeries.includes(item.key)}
                >
                  <span className="cmp-dot" style={{ background: item.color }} />
                  {t(`campaignsUi.metrics.${item.key}`)}
                </button>
              </li>
            ))}
          </ul>
          <div className="cmp-segmented" role="group">
            {(["day", "week", "month"] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={interval === value ? "is-active" : ""}
                onClick={() => onIntervalChange(value)}
              >
                {t(`campaignsUi.charts.${value === "day" ? "daily" : value === "week" ? "weekly" : "monthly"}`)}
              </button>
            ))}
          </div>
        </div>
      </header>
      <div className="cmp-area">
        {loading && !series ? (
          <div className="cmp-skel cmp-skel-chart" />
        ) : error && !series ? (
          <div className="cmp-inline-error">
            <CIcon name="alert" size={16} />
            <span>{t("campaignsUi.charts.loadError")}</span>
            <button type="button" className="cmp-link-button" onClick={onRetry}>
              {t("campaignsUi.table.retry")}
            </button>
          </div>
        ) : (
          <>
            {!hasData && <p className="cmp-chart-empty">{t("campaignsUi.charts.empty")}</p>}
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  {SERIES.map((item) => (
                    <linearGradient key={item.key} id={`cmp-grad-${item.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={item.color} stopOpacity={0.22} />
                      <stop offset="100%" stopColor={item.color} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid stroke="var(--cmp-grid)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(value: string) => formatChartDate(value, interval)}
                  tick={{ fontSize: 11, fill: "var(--muted)" }}
                  tickLine={false}
                  axisLine={false}
                  reversed={rtl}
                  minTickGap={18}
                />
                <YAxis
                  tickFormatter={(value: number) => formatNumber(value)}
                  tick={{ fontSize: 11, fill: "var(--muted)" }}
                  tickLine={false}
                  axisLine={false}
                  orientation={rtl ? "right" : "left"}
                  width={48}
                  allowDecimals={false}
                />
                <Tooltip
                  labelFormatter={(value: string) => formatChartDate(value, interval)}
                  formatter={(value: number, name: string) => [formatNumber(value), t(`campaignsUi.metrics.${name}`)]}
                  contentStyle={{ borderRadius: 10, border: "1px solid var(--cmp-line)", background: "var(--panel)", color: "var(--text)" }}
                />
                {SERIES.filter((item) => !hiddenSeries.includes(item.key)).map((item) => (
                  <Area
                    key={item.key}
                    type="monotone"
                    dataKey={item.key}
                    stroke={item.color}
                    strokeWidth={2}
                    fill={`url(#cmp-grad-${item.key})`}
                    dot={points.length <= 31 ? { r: 2.5, strokeWidth: 0, fill: item.color } : false}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </>
        )}
      </div>
    </article>
  );
}
