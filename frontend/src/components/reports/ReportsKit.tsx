import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatApiError } from "../../lib/api";
import { downloadReport } from "../../lib/reportsHelpers";
import { toastStore } from "../../stores/toast";
import CampaignPopover from "../campaigns/CampaignPopover";
import { CIcon, type CampaignIconName } from "../campaigns/CampaignIcons";
import { formatChartDate, formatNumber } from "../campaigns/campaignUi";
import i18n from "../../i18n";

export type Tone = "teal" | "cyan" | "purple" | "green" | "blue" | "amber" | "red" | "gray" | "slate" | "orange";

export const SERIES_COLORS = {
  primary: "#0f9f8f",
  secondary: "#2f80ed",
  muted: "#94a3b8",
  good: "#12a150",
  bad: "#ef4444",
  warn: "#e0a100",
  purple: "#7c5cff"
};

export function formatMinutes(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value < 60) return i18n.t("reportsUi.units.minutes", { value: formatNumber(Math.round(value * 10) / 10) });
  const h = Math.floor(value / 60);
  const m = Math.round(value % 60);
  return i18n.t("reportsUi.units.hoursMinutes", { h: formatNumber(h), m: formatNumber(m) });
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${new Intl.NumberFormat(i18n.language === "en" ? "en-GB" : "ar-u-nu-latn", { maximumFractionDigits: 1 }).format(value)}%`;
}

export function Tip({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <span className="cmp-tip" data-tip={text} tabIndex={0} aria-label={text}>
      <CIcon name="info" size={13} />
    </span>
  );
}

export function Delta({ value, inverse }: { value: number | null | undefined; inverse?: boolean }) {
  const { t } = useTranslation();
  if (value === undefined) return null;
  if (value === null) return <small className="rp-delta is-na">{t("reportsUi.delta.na")}</small>;
  const direction = value > 0 ? "up" : value < 0 ? "down" : "flat";
  const good = direction === "flat" ? "flat" : (direction === "up") !== Boolean(inverse) ? "good" : "bad";
  return (
    <small className={`rp-delta is-${good}`}>
      {direction === "up" ? "▲" : direction === "down" ? "▼" : "•"} {direction === "flat" ? t("reportsUi.delta.same") : formatPercent(Math.abs(value))}
      <span> {t("reportsUi.delta.vsPrevious")}</span>
    </small>
  );
}

export type KpiProps = {
  icon: CampaignIconName;
  tone: Tone;
  label: string;
  /** `null` means the metric has no data; `undefined` means it is still loading. */
  value: number | null | undefined;
  display?: (value: number) => string;
  tip?: string;
  hint?: string;
  delta?: number | null;
  inverse?: boolean;
  onClick?: () => void;
  loading?: boolean;
};

export function Kpi({ icon, tone, label, value, display = formatNumber, tip, hint, delta, inverse, onClick, loading }: KpiProps) {
  const { t } = useTranslation();
  if (value === undefined && loading) {
    return (
      <div className="cmp-kpi cmp-skeleton-card" aria-busy="true">
        <span className="cmp-skel cmp-skel-icon" />
        <span className="cmp-skel cmp-skel-line" />
        <span className="cmp-skel cmp-skel-value" />
      </div>
    );
  }
  const missing = value === null || value === undefined;
  const content = (
    <>
      <span className={`cmp-kpi-icon tone-${tone}`}>
        <CIcon name={icon} size={20} />
      </span>
      <span className="cmp-kpi-text">
        <span className="cmp-kpi-label">
          {label}
          <Tip text={tip} />
        </span>
        <strong className={`cmp-kpi-value${missing ? " is-muted" : ""}`}>{missing ? "—" : display(value as number)}</strong>
        {missing ? <small className="cmp-kpi-hint">{t("reportsUi.state.noData")}</small> : hint && <small className="cmp-kpi-hint">{hint}</small>}
        {!missing && <Delta value={delta} inverse={inverse} />}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className="cmp-kpi" onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className="cmp-kpi is-static">{content}</div>
  );
}

export function KpiGrid({ children, columns }: { children: ReactNode; columns?: number }) {
  return (
    <section className="rp-kpis" data-cols={columns ?? 4} style={columns ? ({ "--rp-cols": columns } as React.CSSProperties) : undefined}>
      {children}
    </section>
  );
}

export function Card({
  title,
  tip,
  actions,
  children,
  className = "",
  flush
}: {
  title?: ReactNode;
  tip?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <article className={`cmp-card rp-card${flush ? " is-flush" : ""} ${className}`}>
      {(title || actions) && (
        <header className="cmp-card-head rp-card-head">
          {title && (
            <h3>
              {title}
              <Tip text={tip} />
            </h3>
          )}
          {actions && <div className="rp-card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </article>
  );
}

export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" }) {
  return (
    <p className={`rp-note is-${tone}`}>
      <CIcon name={tone === "warn" ? "alert" : "info"} size={14} />
      <span>{children}</span>
    </p>
  );
}

export function EmptyState({ icon = "report", title, hint, action }: { icon?: CampaignIconName; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="cmp-empty rp-empty">
      <span className="cmp-empty-icon">
        <CIcon name={icon} size={22} />
      </span>
      <strong>{title}</strong>
      {hint && <small>{hint}</small>}
      {action}
    </div>
  );
}

export function ErrorState({ onRetry, error }: { onRetry: () => void; error?: unknown }) {
  const { t } = useTranslation();
  const forbidden = (error as { response?: { status?: number } } | undefined)?.response?.status === 403;
  return (
    <div className="cmp-inline-error rp-error" role="alert">
      <CIcon name="alert" size={16} />
      <span>{forbidden ? t("reportsUi.state.noPermission") : t("reportsUi.state.error")}</span>
      {!forbidden && (
        <button type="button" className="cmp-link-button" onClick={onRetry}>
          {t("reportsUi.state.retry")}
        </button>
      )}
    </div>
  );
}

export function SkeletonBlock({ tall }: { tall?: boolean }) {
  return <div className={`cmp-skel cmp-skel-block${tall ? " tall" : ""}`} aria-busy="true" />;
}

export type BarRow = { key: string; label: string; values: number[]; onClick?: () => void };

/** Horizontal bars for ranking agents, teams and categories. Each row may hold one or two series. */
export function HBars({
  rows,
  series,
  emptyLabel,
  limit = 10
}: {
  rows: BarRow[];
  series: { label: string; color: string }[];
  emptyLabel: string;
  limit?: number;
}) {
  const visible = rows.slice(0, limit);
  const max = Math.max(1, ...visible.flatMap((row) => row.values));
  if (!visible.length || visible.every((row) => row.values.every((value) => !value))) {
    return <p className="cmp-empty-inline">{emptyLabel}</p>;
  }
  return (
    <div className="rp-hbars">
      {series.length > 1 && (
        <ul className="cmp-series-legend rp-legend">
          {series.map((item) => (
            <li key={item.label}>
              <span className="rp-legend-item">
                <span className="cmp-dot" style={{ background: item.color }} />
                {item.label}
              </span>
            </li>
          ))}
        </ul>
      )}
      {visible.map((row) => {
        const tooltip = `${row.label} — ${series.map((item, index) => `${item.label}: ${formatNumber(row.values[index] ?? 0)}`).join(" · ")}`;
        const body = (
          <>
            <span className="rp-hbar-label" title={row.label}>
              {row.label}
            </span>
            <span className="rp-hbar-tracks">
              {series.map((item, index) => (
                <span key={item.label} className="rp-hbar-track">
                  <span className="rp-hbar-fill" style={{ width: `${((row.values[index] ?? 0) / max) * 100}%`, background: item.color }} />
                </span>
              ))}
            </span>
            <span className="rp-hbar-values">
              {row.values.map((value, index) => (
                <strong key={index} style={series.length > 1 ? { color: series[index]?.color } : undefined}>
                  {formatNumber(value)}
                </strong>
              ))}
            </span>
          </>
        );
        return row.onClick ? (
          <button key={row.key} type="button" className="rp-hbar is-clickable" title={tooltip} onClick={row.onClick}>
            {body}
          </button>
        ) : (
          <div key={row.key} className="rp-hbar" title={tooltip}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

export type DonutSlice = { key: string; label: string; value: number; color: string };

/** Donut for distributions whose parts never overlap. */
export function Donut({ slices, centerLabel, emptyLabel }: { slices: DonutSlice[]; centerLabel: string; emptyLabel: string }) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const visible = slices.filter((slice) => slice.value > 0);
  return (
    <div className="cmp-donut-wrap rp-donut-wrap">
      <ul className="cmp-donut-legend">
        {slices.map((slice) => (
          <li key={slice.key}>
            <span className="rp-donut-row">
              <span className="cmp-dot" style={{ background: slice.color }} />
              <span className="cmp-legend-label">{slice.label}</span>
              <strong>{formatNumber(slice.value)}</strong>
              <small>{total ? formatPercent(Math.round((slice.value / total) * 1000) / 10) : "—"}</small>
            </span>
          </li>
        ))}
      </ul>
      <div className="cmp-donut">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={visible.length ? visible : [{ key: "none", label: "", value: 1, color: "var(--cmp-line)" }]}
              dataKey="value"
              nameKey="label"
              innerRadius="64%"
              outerRadius="96%"
              paddingAngle={visible.length > 1 ? 2 : 0}
              stroke="none"
              isAnimationActive={false}
            >
              {(visible.length ? visible : [{ key: "none", color: "var(--cmp-line)" }]).map((slice) => (
                <Cell key={slice.key} fill={slice.color} />
              ))}
            </Pie>
            {visible.length > 0 && (
              <Tooltip
                formatter={(value: number, name: string) => [formatNumber(value), name]}
                contentStyle={{ borderRadius: 10, border: "1px solid var(--cmp-line)", background: "var(--panel)", color: "var(--text)" }}
              />
            )}
          </PieChart>
        </ResponsiveContainer>
        <div className="cmp-donut-center">
          <strong>{formatNumber(total)}</strong>
          <span>{total ? centerLabel : emptyLabel}</span>
        </div>
      </div>
    </div>
  );
}

export type SeriesDef = { key: string; label: string; color: string };

export function ActivityChart({
  points,
  series,
  emptyLabel,
  onSelectDate
}: {
  points: Record<string, number | string>[];
  series: SeriesDef[];
  emptyLabel: string;
  onSelectDate?: (date: string) => void;
}) {
  const { i18n: i18nInstance } = useTranslation();
  const rtl = i18nInstance.language !== "en";
  const [hidden, setHidden] = useState<string[]>([]);
  const hasData = points.some((point) => series.some((item) => Number(point[item.key]) > 0));
  return (
    <div className="rp-activity">
      <ul className="cmp-series-legend rp-legend">
        {series.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className={hidden.includes(item.key) ? "is-off" : ""}
              aria-pressed={!hidden.includes(item.key)}
              onClick={() => setHidden((current) => (current.includes(item.key) ? current.filter((key) => key !== item.key) : [...current, item.key]))}
            >
              <span className="cmp-dot" style={{ background: item.color }} />
              {item.label}
            </button>
          </li>
        ))}
      </ul>
      <div className="cmp-area rp-area">
        {!hasData && <p className="cmp-chart-empty">{emptyLabel}</p>}
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={points}
            margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            onClick={(state) => {
              if (onSelectDate && state?.activeLabel) onSelectDate(String(state.activeLabel));
            }}
          >
            <defs>
              {series.map((item) => (
                <linearGradient key={item.key} id={`rp-grad-${item.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={item.color} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={item.color} stopOpacity={0.02} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke="var(--cmp-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => formatChartDate(value, "day")}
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
              labelFormatter={(value: string) => formatChartDate(value, "day")}
              formatter={(value: number, name: string) => [formatNumber(value), series.find((item) => item.key === name)?.label ?? name]}
              contentStyle={{ borderRadius: 10, border: "1px solid var(--cmp-line)", background: "var(--panel)", color: "var(--text)" }}
            />
            {series
              .filter((item) => !hidden.includes(item.key))
              .map((item) => (
                <Area
                  key={item.key}
                  type="monotone"
                  dataKey={item.key}
                  stroke={item.color}
                  strokeWidth={2}
                  fill={`url(#rp-grad-${item.key})`}
                  dot={points.length <= 31 ? { r: 2.5, strokeWidth: 0, fill: item.color } : false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export type Column<T> = {
  id: string;
  label: string;
  render: (row: T) => ReactNode;
  sort?: (row: T) => string | number | null | undefined;
  num?: boolean;
  primary?: boolean;
  hideable?: boolean;
};

/** Client-side table over a report's rows: search, sort, paging, column choice. Rows become cards on phones. */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchText,
  onRowClick,
  pageSize = 10,
  emptyLabel,
  loading,
  toolbar
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  searchText?: (row: T) => string;
  onRowClick?: (row: T) => void;
  pageSize?: number;
  emptyLabel: string;
  loading?: boolean;
  toolbar?: ReactNode;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(1);
  const [hidden, setHidden] = useState<string[]>([]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const base = needle && searchText ? rows.filter((row) => searchText(row).toLowerCase().includes(needle)) : rows;
    if (!sort) return base;
    const column = columns.find((item) => item.id === sort.id);
    if (!column?.sort) return base;
    const pick = column.sort;
    return [...base].sort((a, b) => {
      const av = pick(a);
      const bv = pick(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const result = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), i18n.language);
      return sort.dir === "asc" ? result : -result;
    });
  }, [rows, query, sort, columns, searchText]);

  useEffect(() => setPage(1), [query, sort, rows]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pages);
  const slice = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const visibleColumns = columns.filter((column) => !hidden.includes(column.id));
  const hideable = columns.filter((column) => column.hideable !== false && !column.primary);

  const onSort = (column: Column<T>) => {
    if (!column.sort) return;
    setSort((current) =>
      current?.id === column.id ? (current.dir === "desc" ? { id: column.id, dir: "asc" } : null) : { id: column.id, dir: column.num ? "desc" : "asc" }
    );
  };

  return (
    <div className="rp-table">
      {(searchText || hideable.length > 2 || toolbar) && (
        <div className="cmp-toolbar rp-table-toolbar">
          {searchText && (
            <label className="cmp-search is-small">
              <CIcon name="search" size={15} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("reportsUi.filters.search")} aria-label={t("reportsUi.filters.search")} />
              {query && (
                <button type="button" className="cmp-icon-btn" onClick={() => setQuery("")} aria-label={t("reportsUi.filters.reset")}>
                  <CIcon name="x" size={13} />
                </button>
              )}
            </label>
          )}
          <span className="cmp-toolbar-spacer" />
          {toolbar}
          {hideable.length > 2 && (
            <CampaignPopover
              trigger={({ toggle }) => (
                <button type="button" className="cmp-btn cmp-btn-sm cmp-btn-ghost" onClick={toggle}>
                  <CIcon name="columns" size={14} />
                  <span className="cmp-btn-text">{t("reportsUi.filters.columns")}</span>
                </button>
              )}
            >
              <ul className="cmp-menu">
                {hideable.map((column) => (
                  <li key={column.id}>
                    <button
                      type="button"
                      onClick={() => setHidden((current) => (current.includes(column.id) ? current.filter((id) => id !== column.id) : [...current, column.id]))}
                    >
                      <CIcon name={hidden.includes(column.id) ? "x" : "check"} size={14} />
                      {column.label}
                    </button>
                  </li>
                ))}
              </ul>
            </CampaignPopover>
          )}
        </div>
      )}
      {loading && !rows.length ? (
        <div className="rp-table-skeleton">
          {Array.from({ length: 4 }).map((_, index) => (
            <span key={index} className="cmp-skel cmp-skel-line" />
          ))}
        </div>
      ) : !filtered.length ? (
        <p className="cmp-empty-inline">{rows.length ? t("reportsUi.table.noResults") : emptyLabel}</p>
      ) : (
        <>
          <div className="cmp-table-scroll rp-table-scroll">
            <table className="cmp-table">
              <thead>
                <tr>
                  {visibleColumns.map((column) => (
                    <th key={column.id} className={column.num ? "is-num" : undefined} aria-sort={sort?.id === column.id ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                      {column.sort ? (
                        <button type="button" className="rp-th-sort" onClick={() => onSort(column)}>
                          {column.label}
                          {sort?.id === column.id && <CIcon name={sort.dir === "asc" ? "chevronUp" : "chevronDown"} size={12} />}
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  ))}
                  {onRowClick && <th className="rp-col-open" aria-hidden="true" />}
                </tr>
              </thead>
              <tbody>
                {slice.map((row) => (
                  <tr
                    key={rowKey(row)}
                    className={onRowClick ? "is-clickable" : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              onRowClick(row);
                            }
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                  >
                    {visibleColumns.map((column) => (
                      <td key={column.id} data-label={column.label} className={`${column.num ? "is-num" : ""}${column.primary ? " rp-cell-primary" : ""}`}>
                        {column.render(row)}
                      </td>
                    ))}
                    {onRowClick && (
                      <td className="rp-col-open" aria-label={t("reportsUi.table.open")}>
                        <CIcon name="chevronLeft" size={15} className="cmp-flip-ltr" />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length > pageSize && (
            <div className="cmp-pagination rp-pagination">
              <span className="cmp-range">
                {t("reportsUi.table.range", {
                  from: formatNumber((safePage - 1) * pageSize + 1),
                  to: formatNumber(Math.min(safePage * pageSize, filtered.length)),
                  total: formatNumber(filtered.length)
                })}
              </span>
              <div className="cmp-pager">
                <button type="button" className="cmp-icon-btn" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} aria-label={t("reportsUi.table.previous")}>
                  <CIcon name="chevronRight" size={16} className="cmp-flip-ltr" />
                </button>
                <span className="cmp-page-btn is-active">{formatNumber(safePage)}</span>
                <button type="button" className="cmp-icon-btn" disabled={safePage >= pages} onClick={() => setPage(safePage + 1)} aria-label={t("reportsUi.table.next")}>
                  <CIcon name="chevronLeft" size={16} className="cmp-flip-ltr" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Drawer({
  title,
  subtitle,
  icon = "report",
  onClose,
  children,
  footer
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: CampaignIconName;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="cmp-drawer-layer">
      <button type="button" className="cmp-drawer-backdrop" aria-label={t("campaignsUi.actions.close")} onClick={onClose} />
      <aside className="cmp-drawer rp-drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="cmp-drawer-header">
          <div className="cmp-drawer-title">
            <span className="cmp-name-icon is-large">
              <CIcon name={icon} size={18} />
            </span>
            <div>
              <h3 title={title}>{title}</h3>
              {subtitle && <div className="cmp-drawer-sub">{subtitle}</div>}
            </div>
          </div>
          <div className="cmp-drawer-head-actions">
            <button type="button" className="cmp-icon-btn" onClick={onClose} aria-label={t("campaignsUi.actions.close")}>
              <CIcon name="x" size={18} />
            </button>
          </div>
        </header>
        <div className="cmp-drawer-body">{children}</div>
        {footer && <footer className="cmp-drawer-footer">{footer}</footer>}
      </aside>
    </div>
  );
}

export function StatList({ items }: { items: { label: string; value: ReactNode; tip?: string }[] }) {
  return (
    <dl className="rp-stat-list">
      {items.map((item) => (
        <div key={item.label}>
          <dt>
            {item.label}
            <Tip text={item.tip} />
          </dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`cmp-status-badge tone-${tone}`}>{children}</span>;
}

export type ExportItem = { label: string; path: string; days?: number; baseName: string; download?: (format: "xlsx" | "csv") => Promise<void> };

export function ExportMenu({ items }: { items: ExportItem[] }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) return null;
  const run = async (item: ExportItem, format: "xlsx" | "csv", close: () => void) => {
    setBusy(`${item.path}:${format}`);
    try {
      if (item.download) await item.download(format);
      else await downloadReport(item.path, `${item.baseName}.${format}`, format, item.days);
      close();
    } catch (error) {
      toastStore.getState().show(formatApiError(error, t("reportsUi.export.failed")), "error");
    } finally {
      setBusy(null);
    }
  };
  return (
    <CampaignPopover
      trigger={({ toggle }) => (
        <button type="button" className="cmp-btn" onClick={toggle} disabled={Boolean(busy)}>
          {busy ? <span className="cmp-spinner" aria-hidden="true" /> : <CIcon name="download" size={16} />}
          <span className="cmp-btn-text">{t("reportsUi.export.button")}</span>
        </button>
      )}
    >
      {(close) => (
        <div className="cmp-menu rp-export-menu">
          {items.map((item) => (
            <div key={item.path} className="rp-export-row">
              <span>{item.label}</span>
              <span className="rp-export-formats">
                <button type="button" onClick={() => void run(item, "xlsx", close)} disabled={Boolean(busy)}>
                  {t("reportsUi.export.excel")}
                </button>
                <button type="button" onClick={() => void run(item, "csv", close)} disabled={Boolean(busy)}>
                  {t("reportsUi.export.csv")}
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </CampaignPopover>
  );
}
