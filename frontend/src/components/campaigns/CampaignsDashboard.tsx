import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api, formatApiError } from "../../lib/api";
import { toastStore } from "../../stores/toast";
import {
  DEFAULT_FILTERS,
  campaignAnalyticsApi,
  campaignKeys,
  filterParams,
  type CampaignFilterState,
  type CampaignRow,
  type SortField
} from "./campaignAnalytics";
import CampaignCalendar from "./CampaignCalendar";
import { CampaignPerformanceChart, CampaignStatusChart } from "./CampaignCharts";
import CampaignDetailsDrawer, { type DrawerTab } from "./CampaignDetailsDrawer";
import CampaignFiltersToolbar, { countActiveFilters } from "./CampaignFiltersToolbar";
import { CIcon } from "./CampaignIcons";
import CampaignKpiCards from "./CampaignKpiCards";
import CampaignStatusTabs, { CampaignViewSwitcher } from "./CampaignStatusTabs";
import CampaignsTable, { type CampaignActionId, type CampaignPermissions } from "./CampaignsTable";
import { formatNumber, formatTime, useCampaignPrefs, useDebouncedValue, usePageVisible } from "./campaignUi";
import "./campaigns.css";

const POLL_MS = 5000;
const PAGE_SIZES = [10, 25, 50, 100];
const DEFAULT_TZ = "Asia/Kuwait";

type FollowUpType = "not_delivered" | "not_read" | "failed";

export type CampaignsDashboardHandlers = {
  onPause: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onArchive: (id: string) => Promise<void>;
  onUnarchive: (id: string) => Promise<void>;
  onDeleteDraft: (id: string) => Promise<void>;
  onStartDraft: (id: string) => Promise<void>;
  onFollowUp: (id: string, type: FollowUpType) => Promise<void>;
  onDuplicate: (row: CampaignRow) => void;
  onOpenReport: (id: string) => void;
  onCreate: () => void;
  onLinks: () => void;
};

type Confirm = { title: string; body: string; confirmLabel: string; danger?: boolean; run: () => Promise<void> };

function ConfirmDialog({ confirm, onClose }: { confirm: Confirm; onClose: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="cmp-modal-layer" role="presentation">
      <button type="button" className="cmp-drawer-backdrop" aria-label={t("campaignsUi.actions.close")} onClick={onClose} />
      <div className="cmp-modal" role="alertdialog" aria-modal="true" aria-labelledby="cmp-confirm-title">
        <h3 id="cmp-confirm-title">{confirm.title}</h3>
        <p>{confirm.body}</p>
        <div className="cmp-modal-actions">
          <button type="button" className="cmp-btn cmp-btn-ghost" onClick={onClose} disabled={busy}>
            {t("campaignsUi.actions.close")}
          </button>
          <button
            type="button"
            className={`cmp-btn ${confirm.danger ? "cmp-btn-danger" : "cmp-btn-primary"}`}
            disabled={busy}
            autoFocus
            onClick={async () => {
              setBusy(true);
              try {
                await confirm.run();
              } finally {
                setBusy(false);
                onClose();
              }
            }}
          >
            {busy && <span className="cmp-spinner" aria-hidden="true" />}
            {confirm.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CampaignsDashboard({
  userId,
  permissions,
  channelOptions,
  handlers,
  actionBusyId,
  focusCampaignId,
  onFocusHandled,
  hidden
}: {
  userId?: string;
  permissions: string[];
  channelOptions: { id: string; label: string }[];
  handlers: CampaignsDashboardHandlers;
  actionBusyId: string | null;
  focusCampaignId?: string | null;
  onFocusHandled?: () => void;
  hidden?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const { prefs, update: updatePrefs, resetColumns } = useCampaignPrefs(userId);
  const pageVisible = usePageVisible();
  const perms: CampaignPermissions = {
    canCreate: permissions.includes("campaigns.create"),
    canApprove: permissions.includes("campaigns.approve")
  };

  const [filters, setFilters] = useState<CampaignFilterState>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput, 400);
  const [sort, setSort] = useState<SortField>("created_at");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<{ id: string; tab: DrawerTab } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [followUpFor, setFollowUpFor] = useState<CampaignRow | null>(null);
  const [hiddenSeries, setHiddenSeries] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [localBusy, setLocalBusy] = useState<string | null>(null);
  const [timeZone, setTimeZone] = useState(DEFAULT_TZ);

  useEffect(() => {
    setFilters((current) => (current.search === debouncedSearch ? current : { ...current, search: debouncedSearch }));
  }, [debouncedSearch]);

  const patchFilters = (patch: Partial<CampaignFilterState>) => setFilters((current) => ({ ...current, ...patch }));

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [filters, sort, order, prefs.pageSize]);

  useEffect(() => {
    if (!focusCampaignId) return;
    setDrawer({ id: focusCampaignId, tab: "overview" });
    onFocusHandled?.();
  }, [focusCampaignId, onFocusHandled]);

  const baseParams = useMemo(() => filterParams(filters, timeZone), [filters, timeZone]);
  const tabParams = useMemo(() => filterParams(filters, timeZone, { includeStatus: false }), [filters, timeZone]);
  const listParams = useMemo(() => ({ ...baseParams, page, page_size: prefs.pageSize, sort, order }), [baseParams, page, prefs.pageSize, sort, order]);
  const enabled = !hidden;

  const list = useQuery({
    queryKey: campaignKeys.list(listParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.list(listParams, signal),
    placeholderData: keepPreviousData,
    enabled: enabled && prefs.view === "table",
    refetchInterval: (query) => (query.state.data?.has_running && pageVisible ? POLL_MS : false)
  });
  const live = Boolean(list.data?.has_running) && pageVisible;
  const poll = live ? POLL_MS : false;

  const summary = useQuery({
    queryKey: campaignKeys.summary(tabParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.summary(tabParams, signal),
    placeholderData: keepPreviousData,
    enabled,
    refetchInterval: (query) => ((live || (query.state.data?.status_counts?.running ?? 0) > 0) && pageVisible ? POLL_MS : false)
  });
  const statusSummary = summary.data;
  const kpiParams = baseParams;
  const kpis = useQuery({
    queryKey: campaignKeys.summary(kpiParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.summary(kpiParams, signal),
    placeholderData: keepPreviousData,
    enabled: enabled && filters.statuses.length > 0,
    refetchInterval: poll
  });
  const kpiSummary = filters.statuses.length > 0 ? kpis.data : statusSummary;

  useEffect(() => {
    const tz = statusSummary?.timezone;
    if (tz && tz !== timeZone) setTimeZone(tz);
  }, [statusSummary?.timezone, timeZone]);

  const performanceParams = useMemo(() => ({ ...baseParams, interval: prefs.chartInterval }), [baseParams, prefs.chartInterval]);
  const performance = useQuery({
    queryKey: campaignKeys.performance(performanceParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.performance(performanceParams, signal),
    placeholderData: keepPreviousData,
    enabled: enabled && !prefs.analyticsCollapsed,
    refetchInterval: poll
  });

  const filterOptions = useQuery({
    queryKey: campaignKeys.filterOptions,
    queryFn: ({ signal }) => campaignAnalyticsApi.filterOptions(signal),
    staleTime: 5 * 60_000,
    enabled
  });

  const columns = prefs.columnOrder.filter((id) => prefs.visibleColumns.includes(id));
  const rows = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / prefs.pageSize));
  const generatedAt = list.data?.generated_at ?? statusSummary?.generated_at;

  const onSort = (field: SortField) => {
    if (field === sort) setOrder((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSort(field);
      setOrder(field === "name" ? "asc" : "desc");
    }
  };

  const resetFilters = () => {
    setSearchInput("");
    setFilters(DEFAULT_FILTERS);
  };

  async function runExport(format: "csv" | "xlsx", scope: "selected" | "all") {
    setExporting(true);
    try {
      const params = scope === "selected" ? { ids: [...selected], sort, order } : { ...baseParams, sort, order };
      await campaignAnalyticsApi.exportCampaigns(params, format);
    } catch (error) {
      toastStore.getState().show(formatApiError(error, t("campaignsUi.actions.exportFailed")), "error");
    } finally {
      setExporting(false);
    }
  }

  const withBusy = async (id: string, fn: () => Promise<void>) => {
    setLocalBusy(id);
    try {
      await fn();
    } finally {
      setLocalBusy(null);
    }
  };

  const a = (key: string) => t(`campaignsUi.actions.${key}`);

  function onAction(action: CampaignActionId, row: CampaignRow) {
    switch (action) {
      case "details":
        setDrawer({ id: row.id, tab: "overview" });
        return;
      case "preview":
        setDrawer({ id: row.id, tab: "message" });
        return;
      case "report":
        handlers.onOpenReport(row.id);
        return;
      case "retryFailed":
        toastStore.getState().show(a("retryHint"), "success");
        handlers.onOpenReport(row.id);
        return;
      case "duplicate":
        if (!perms.canCreate) return toastStore.getState().show(a("noPermission"), "error");
        handlers.onDuplicate(row);
        setDrawer(null);
        return;
      case "pause":
        setConfirm({ title: a("confirmPauseTitle"), body: a("confirmPauseBody"), confirmLabel: a("pause"), run: () => handlers.onPause(row.id) });
        return;
      case "resume":
        setConfirm({
          title: a("confirmResumeTitle"),
          body: a("confirmResumeBody"),
          confirmLabel: a("resume"),
          run: () =>
            withBusy(row.id, async () => {
              try {
                await api.post(`/campaigns/${row.id}/start`, undefined, { skipGlobalErrorToast: true });
                toastStore.getState().show(a("resumed"), "success");
              } catch (error) {
                toastStore.getState().show(formatApiError(error, a("resumeFailed")), "error");
              }
              await client.invalidateQueries({ queryKey: ["campaigns"] });
            })
        });
        return;
      case "startDraft":
        setConfirm({ title: a("confirmStartTitle"), body: a("confirmStartBody"), confirmLabel: a("startDraft"), run: () => handlers.onStartDraft(row.id) });
        return;
      case "cancel":
        void handlers.onCancel(row.id);
        return;
      case "followUp":
        setFollowUpFor(row);
        return;
      case "archive":
        void handlers.onArchive(row.id);
        return;
      case "unarchive":
        void handlers.onUnarchive(row.id);
        return;
      case "deleteDraft":
        void handlers.onDeleteDraft(row.id).then(() => setDrawer((current) => (current?.id === row.id ? null : current)));
        return;
      case "exportRecipients":
        void withBusy(row.id, async () => {
          try {
            await campaignAnalyticsApi.exportRecipients(row.id, "xlsx");
          } catch (error) {
            toastStore.getState().show(formatApiError(error, a("exportFailed")), "error");
          }
        });
        return;
    }
  }

  const activeFilterCount = countActiveFilters(filters);
  const emptyState = (
    <div className="cmp-empty">
      <span className="cmp-empty-icon"><CIcon name="megaphone" size={26} /></span>
      <strong>{activeFilterCount ? t("campaignsUi.table.emptyFiltered") : t("campaignsUi.table.emptyNone")}</strong>
      <div className="cmp-empty-actions">
        {activeFilterCount > 0 && (
          <button type="button" className="cmp-btn cmp-btn-ghost cmp-btn-sm" onClick={resetFilters}>
            {t("campaignsUi.filters.reset")}
          </button>
        )}
        {perms.canCreate && (
          <button type="button" className="cmp-btn cmp-btn-primary cmp-btn-sm" onClick={handlers.onCreate}>
            <CIcon name="plus" size={14} />
            {t("campaignsUi.createCampaign")}
          </button>
        )}
      </div>
    </div>
  );

  const from = total === 0 ? 0 : (page - 1) * prefs.pageSize + 1;
  const to = Math.min(page * prefs.pageSize, total);
  const pagination = (
    <div className="cmp-pagination">
      <span className="cmp-range">
        {t("campaignsUi.table.range", { from: formatNumber(from), to: formatNumber(to), total: formatNumber(total) })}
        {selected.size > 0 && <span className="cmp-selected-count"> · {t("campaignsUi.filters.selected", { count: selected.size })}</span>}
      </span>
      <div className="cmp-pager">
        <button type="button" className="cmp-icon-btn" disabled={page <= 1} onClick={() => setPage(1)} aria-label={t("campaignsUi.table.first")}>
          <CIcon name="chevronRight" size={14} className="cmp-flip-ltr" />
          <CIcon name="chevronRight" size={14} className="cmp-flip-ltr cmp-pager-double" />
        </button>
        <button type="button" className="cmp-icon-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label={t("campaignsUi.calendar.previous")}>
          <CIcon name="chevronRight" size={16} className="cmp-flip-ltr" />
        </button>
        {Array.from({ length: pages }, (_, index) => index + 1)
          .filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1)
          .reduce<(number | "gap")[]>((acc, n, index, arr) => {
            if (index > 0 && n - (arr[index - 1] as number) > 1) acc.push("gap");
            acc.push(n);
            return acc;
          }, [])
          .map((item, index) =>
            item === "gap" ? (
              <span key={`gap-${index}`} className="cmp-pager-gap">…</span>
            ) : (
              <button key={item} type="button" className={`cmp-page-btn${item === page ? " is-active" : ""}`} aria-current={item === page ? "page" : undefined} onClick={() => setPage(item)}>
                {formatNumber(item)}
              </button>
            )
          )}
        <button type="button" className="cmp-icon-btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label={t("campaignsUi.calendar.next")}>
          <CIcon name="chevronLeft" size={16} className="cmp-flip-ltr" />
        </button>
        <button type="button" className="cmp-icon-btn" disabled={page >= pages} onClick={() => setPage(pages)} aria-label={t("campaignsUi.table.last")}>
          <CIcon name="chevronLeft" size={14} className="cmp-flip-ltr" />
          <CIcon name="chevronLeft" size={14} className="cmp-flip-ltr cmp-pager-double" />
        </button>
      </div>
      <label className="cmp-page-size">
        <select value={prefs.pageSize} onChange={(event) => updatePrefs({ pageSize: Number(event.target.value) })} aria-label={t("campaignsUi.table.rowsPerPage")}>
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>{size}</option>
          ))}
        </select>
        <span>{t("campaignsUi.table.rowsPerPage")}</span>
      </label>
    </div>
  );

  return (
    <div className={`cmp-dashboard${hidden ? " is-hidden" : ""}`} dir={i18n.dir()} hidden={hidden}>
      <header className="cmp-header">
        <div className="cmp-header-text">
          <h1>{t("campaignsUi.title")}</h1>
          <p>{t("campaignsUi.subtitle")}</p>
        </div>
        <div className="cmp-header-actions">
          {generatedAt && (
            <span className={`cmp-updated${live ? " is-live" : ""}`} title={live ? t("campaignsUi.liveUpdating") : undefined}>
              {live && <span className="cmp-live-dot" aria-hidden="true" />}
              {t("campaignsUi.lastUpdated", { time: formatTime(generatedAt, timeZone) })}
            </span>
          )}
          <Link to="/reports?tab=campaigns" className="cmp-btn cmp-btn-ghost">
            <CIcon name="report" size={16} />
            <span className="cmp-btn-text">{t("campaignsUi.campaignReports")}</span>
          </Link>
          <button type="button" className="cmp-btn cmp-btn-ghost" onClick={handlers.onLinks}>
            <CIcon name="link" size={16} />
            <span className="cmp-btn-text">{t("campaignsUi.trackingLinks")}</span>
          </button>
          {perms.canCreate && (
            <button type="button" className="cmp-btn cmp-btn-primary" onClick={handlers.onCreate}>
              <CIcon name="plus" size={16} />
              {t("campaignsUi.createCampaign")}
            </button>
          )}
        </div>
      </header>

      <CampaignKpiCards
        summary={kpiSummary}
        loading={filters.statuses.length > 0 ? kpis.isLoading : summary.isLoading}
        error={filters.statuses.length > 0 ? kpis.isError : summary.isError}
        onRetry={() => (filters.statuses.length > 0 ? kpis.refetch() : summary.refetch())}
        onShowAll={() => patchFilters({ statuses: [] })}
      />

      <section className={`cmp-analytics${prefs.analyticsCollapsed ? " is-collapsed" : ""}`}>
        <button type="button" className="cmp-collapse-toggle" onClick={() => updatePrefs({ analyticsCollapsed: !prefs.analyticsCollapsed })} aria-expanded={!prefs.analyticsCollapsed}>
          <CIcon name={prefs.analyticsCollapsed ? "chevronDown" : "chevronUp"} size={14} />
          {prefs.analyticsCollapsed ? t("campaignsUi.charts.expand") : t("campaignsUi.charts.collapse")}
        </button>
        {!prefs.analyticsCollapsed && (
          <div className="cmp-analytics-grid">
            <CampaignStatusChart
              summary={statusSummary}
              loading={summary.isLoading}
              activeStatuses={filters.statuses}
              onSelectStatus={(status) => patchFilters({ statuses: filters.statuses.length === 1 && filters.statuses[0] === status ? [] : [status] })}
            />
            <CampaignPerformanceChart
              series={performance.data}
              loading={performance.isLoading}
              error={performance.isError}
              interval={prefs.chartInterval}
              onIntervalChange={(interval) => updatePrefs({ chartInterval: interval })}
              hiddenSeries={hiddenSeries}
              onToggleSeries={(key) => setHiddenSeries((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]))}
              onRetry={() => performance.refetch()}
            />
          </div>
        )}
      </section>

      <section className="cmp-list-card">
        <div className="cmp-list-top">
          <CampaignStatusTabs
            counts={statusSummary?.status_counts}
            total={statusSummary?.status_counts_total}
            active={filters.statuses}
            onChange={(statuses) => patchFilters({ statuses })}
          />
          <CampaignViewSwitcher view={prefs.view} onChange={(view) => updatePrefs({ view })} />
        </div>
        <CampaignFiltersToolbar
          filters={filters}
          searchInput={searchInput}
          onSearchInput={setSearchInput}
          onChange={patchFilters}
          onReset={resetFilters}
          channels={channelOptions}
          templates={(filterOptions.data?.templates ?? []).map((item) => ({ id: item.id, label: item.language ? `${item.name} (${item.language})` : item.name }))}
          creators={(filterOptions.data?.creators ?? []).map((item) => ({ id: item.id, label: item.name }))}
          columnOrder={prefs.columnOrder}
          visibleColumns={prefs.visibleColumns}
          onColumnsChange={(columnOrder, visibleColumns) => updatePrefs({ columnOrder, visibleColumns })}
          onColumnsReset={resetColumns}
          selectedCount={selected.size}
          onExport={runExport}
          exporting={exporting}
        />

        {prefs.view === "table" ? (
          list.isError && !list.data ? (
            <div className="cmp-inline-error cmp-table-error">
              <CIcon name="alert" size={16} />
              {t("campaignsUi.table.error")}
              <button type="button" className="cmp-link-button" onClick={() => list.refetch()}>{t("campaignsUi.table.retry")}</button>
            </div>
          ) : (
            <CampaignsTable
              rows={rows}
              columns={columns}
              sort={sort}
              order={order}
              onSort={onSort}
              selected={selected}
              onToggleSelect={(id) =>
                setSelected((current) => {
                  const next = new Set(current);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onToggleAll={(ids, checked) =>
                setSelected((current) => {
                  const next = new Set(current);
                  ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
                  return next;
                })
              }
              onOpen={(row) => setDrawer({ id: row.id, tab: "overview" })}
              activeId={drawer?.id ?? null}
              perms={perms}
              onAction={onAction}
              busyId={localBusy ?? actionBusyId}
              timeZone={timeZone}
              loading={list.isLoading}
              pageSize={prefs.pageSize}
              footer={total > 0 ? pagination : null}
              emptyState={emptyState}
            />
          )
        ) : (
          <CampaignCalendar
            params={baseParams}
            timeZone={timeZone}
            mode={prefs.calendarMode}
            onModeChange={(calendarMode) => updatePrefs({ calendarMode })}
            onOpen={(id) => setDrawer({ id, tab: "overview" })}
            refetchInterval={poll}
          />
        )}
      </section>

      {drawer && (
        <CampaignDetailsDrawer
          campaignId={drawer.id}
          tab={drawer.tab}
          onTabChange={(tab) => setDrawer((current) => (current ? { ...current, tab } : current))}
          onClose={() => setDrawer(null)}
          timeZone={timeZone}
          perms={perms}
          onAction={onAction}
          onDuplicate={(row) => onAction("duplicate", row)}
          onOpenReport={handlers.onOpenReport}
          refetchInterval={pageVisible ? POLL_MS : false}
        />
      )}

      {confirm && <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />}

      {followUpFor && (
        <div className="cmp-modal-layer" role="presentation">
          <button type="button" className="cmp-drawer-backdrop" aria-label={a("close")} onClick={() => setFollowUpFor(null)} />
          <div className="cmp-modal" role="dialog" aria-modal="true" aria-labelledby="cmp-followup-title">
            <h3 id="cmp-followup-title">{a("followUpTitle")}</h3>
            <p>{a("followUpBody")}</p>
            <div className="cmp-followup-options">
              {(["not_delivered", "not_read", "failed"] as FollowUpType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  className="cmp-btn cmp-btn-ghost"
                  onClick={() => {
                    const row = followUpFor;
                    setFollowUpFor(null);
                    void handlers.onFollowUp(row.id, type);
                  }}
                >
                  {t(`campaignsUi.actions.followUpTypes.${type}`)}
                </button>
              ))}
            </div>
            <div className="cmp-modal-actions">
              <button type="button" className="cmp-btn cmp-btn-ghost" onClick={() => setFollowUpFor(null)}>{a("close")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
