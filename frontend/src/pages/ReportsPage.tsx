import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { hasNavPermission, type NavPermissionRule } from "../lib/navPermissions";
import {
  DEFAULT_REPORT_FILTERS,
  RANGE_PRESETS,
  REPORT_TABS,
  ROLLING_PRESETS,
  loadSavedFilters,
  loadSavedLocation,
  resolveLocation,
  resolveRange,
  rollingDays,
  saveFilters,
  saveLocation,
  type PeriodPreset,
  type ReportFilters,
  type ReportTabId,
  type ReportView,
  type ReportViewId
} from "../lib/reportsHelpers";
import { useCurrentUser } from "../hooks/usePermissions";
import { CAMPAIGN_STATUSES, campaignAnalyticsApi } from "../components/campaigns/campaignAnalytics";
import { CIcon } from "../components/campaigns/CampaignIcons";
import { statusLabel } from "../components/campaigns/campaignUi";
import { EmptyState, ExportMenu, Note, type ExportItem } from "../components/reports/ReportsKit";
import { scopeParams, useReport, type TeamDef, type TeamReport, type ViewProps } from "../components/reports/reportsData";
import { AgentsView, AuditView, ConversationsStatusView, EngagementView, OverviewView, TeamsView } from "../components/reports/ReportsOps";
import { ChannelsView, ComplianceView, CustomersView, InactivityView, NamesView, SalesView } from "../components/reports/ReportsPeople";
import { CampaignResultsView, RoiView, campaignParams } from "../components/reports/ReportsCampaigns";
import { AiView, AutomationsView, CatalogView, KnowledgeView, QuickRepliesView } from "../components/reports/ReportsAi";
import "../components/campaigns/campaigns.css";
import "../components/reports/reports.css";

const DEFAULT_TZ = "Asia/Kuwait";

/** Views served by endpoints guarded by a permission other than `reports.view`. */
const VIEW_PERMISSIONS: Partial<Record<ReportViewId, string>> = {
  results: "campaigns.view",
  ai: "contacts.view",
  teams: "conversations.view"
};

const COMPARE_VIEWS: ReportViewId[] = ["overview", "results"];

type AccountOption = { id: string; channel_id?: string; display_phone_number?: string | null; verified_name?: string | null; channel_name?: string | null };

export default function ReportsPage() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useCurrentUser();
  const perms = useMemo(() => user.data?.permissions ?? [], [user.data?.permissions]);
  const can = useCallback((rule?: string) => !rule || hasNavPermission(perms, rule as NavPermissionRule), [perms]);
  const [timeZone, setTimeZone] = useState(DEFAULT_TZ);
  const [filters, setFilters] = useState<ReportFilters>(() => loadSavedFilters());
  const [searchInput, setSearchInput] = useState(filters.campaignSearch);

  const tabs = useMemo(
    () =>
      REPORT_TABS.filter((tab) => can(tab.permission))
        .map((tab) => ({ ...tab, views: tab.views.filter((view) => can(VIEW_PERMISSIONS[view.id])) }))
        .filter((tab) => tab.views.length > 0),
    [can]
  );

  const location = useMemo(() => {
    const fromUrl = resolveLocation(searchParams.get("tab"), searchParams.get("view"));
    const candidate = fromUrl ?? loadSavedLocation() ?? { tab: "overview" as ReportTabId, view: "overview" as ReportViewId };
    const tab = tabs.find((item) => item.id === candidate.tab) ?? tabs[0];
    if (!tab) return null;
    const view = tab.views.find((item) => item.id === candidate.view) ?? tab.views[0];
    return { tab, view };
  }, [searchParams, tabs]);

  useEffect(() => {
    if (!location || !user.data) return;
    saveLocation(location.tab.id, location.view.id);
    if (searchParams.get("tab") !== location.tab.id || (searchParams.get("view") ?? location.tab.views[0].id) !== location.view.id) {
      const next = new URLSearchParams(searchParams);
      next.set("tab", location.tab.id);
      if (location.view.id === location.tab.views[0].id) next.delete("view");
      else next.set("view", location.view.id);
      setSearchParams(next, { replace: true });
    }
  }, [location, searchParams, setSearchParams, user.data]);

  useEffect(() => saveFilters(filters), [filters]);

  useEffect(() => {
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const channel = searchParams.get("channel");
    const team = searchParams.get("team");
    const member = searchParams.get("member");
    const line = searchParams.get("wa");
    if (!from && !to && !channel && !team && !member && !line) return;
    setFilters((current) => {
      const next = { ...current };
      let changed = false;
      if (from && to) {
        const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
        const matched = span <= 1 ? "today" : span <= 7 ? "last7" : span <= 30 ? "last30" : span <= 90 ? "last90" : "custom";
        const preset = searchParams.get("tab") === "campaigns" || matched === "custom" ? "custom" : matched;
        if (current.preset !== preset || (preset === "custom" && (current.dateFrom !== from || current.dateTo !== to))) {
          next.preset = preset;
          next.dateFrom = preset === "custom" ? from : current.dateFrom;
          next.dateTo = preset === "custom" ? to : current.dateTo;
          changed = true;
        }
      }
      if (searchParams.get("tab") === "campaigns" && line && current.channelId !== line) {
        next.channelId = line;
        changed = true;
      }
      if (searchParams.get("tab") !== "campaigns") {
        if (channel && current.channelId !== channel) {
          next.channelId = channel;
          changed = true;
        }
        if (team && current.teamId !== team) {
          next.teamId = team;
          changed = true;
        }
        if (member && current.memberId !== member) {
          next.memberId = member;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [searchParams]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setFilters((current) => (current.campaignSearch === searchInput ? current : { ...current, campaignSearch: searchInput }));
    }, 400);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  const goTo = useCallback(
    (tabId: ReportTabId, viewId?: ReportViewId) => {
      const next = new URLSearchParams(searchParams);
      next.set("tab", tabId);
      if (viewId) next.set("view", viewId);
      else next.delete("view");
      setSearchParams(next);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [searchParams, setSearchParams]
  );

  const patchFilters = useCallback((patch: Partial<ReportFilters>) => setFilters((current) => ({ ...current, ...patch })), []);

  const view: ReportView | undefined = location?.view;
  const isResults = view?.id === "results";
  const isScoped = ["overview", "status", "performance", "teams"].includes(view?.id ?? "");
  const rolling = rollingDays(filters.preset, view?.maxDays);
  const range = useMemo(() => resolveRange(filters, timeZone), [filters, timeZone]);
  const spanDays = range.from && range.to
    ? Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1
    : rolling.days;
  const days = view?.id === "ai" ? Math.min(Math.max(spanDays, 1), 365) : rolling.days;
  const peopleParams = useMemo(
    () => scopeParams({ ...filters, memberId: "" }, days, timeZone),
    [filters, days, timeZone]
  );
  const accounts = useQuery({
    queryKey: ["whatsapp-accounts"],
    queryFn: async () => (await api.get<AccountOption[]>("/whatsapp/accounts")).data,
    enabled: isResults || isScoped,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false
  });
  useEffect(() => {
    const rows = accounts.data;
    if (!rows || !location) return;
    setFilters((current) => {
      if (!current.channelId) return current;
      if (location.tab.id === "campaigns") {
        if (rows.some((item) => item.id === current.channelId)) return current;
        const match = rows.find((item) => item.channel_id === current.channelId);
        return match ? { ...current, channelId: match.id } : { ...current, channelId: "" };
      }
      if (rows.some((item) => item.channel_id === current.channelId)) return current;
      const match = rows.find((item) => item.id === current.channelId);
      return match?.channel_id ? { ...current, channelId: match.channel_id } : { ...current, channelId: "" };
    });
  }, [accounts.data, location]);
  const teamOptions = useQuery({
    queryKey: ["assignment-teams"],
    queryFn: async () => (await api.get<TeamDef[]>("/assignments/teams")).data,
    enabled: isScoped && perms.includes("conversations.view"),
    staleTime: 60_000,
    refetchOnWindowFocus: false
  });
  const people = useReport<TeamReport>("/reports/team", peopleParams, isScoped);

  if (user.isLoading) {
    return (
      <main className="page reports-page">
        <div className="cmp-dashboard rp" dir={i18n.dir()}>
          <div className="rp-kpis">
            {Array.from({ length: 4 }).map((_, index) => (
              <span key={index} className="cmp-skel rp-skel-kpi" />
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (!location || !view) {
    return (
      <main className="page reports-page">
        <div className="cmp-dashboard rp" dir={i18n.dir()}>
          <EmptyState icon="alert" title={t("reportsUi.state.noPermission")} />
        </div>
      </main>
    );
  }

  const { tab } = location;
  const presets: PeriodPreset[] = view.period === "range" ? RANGE_PRESETS : ROLLING_PRESETS;
  const presetLabel = (preset: PeriodPreset) => (preset === "today" && view.period === "rolling" ? t("reportsUi.period.last24h") : t(`reportsUi.period.${preset}`));
  const shownPreset: PeriodPreset = view.period === "rolling" && !rolling.supported ? "last30" : filters.preset;
  const canExport = can("reports.export");

  const exportItems: ExportItem[] = [
    ...(isResults
      ? [
          {
            label: t("reportsUi.export.campaignsList"),
            path: "campaign-analytics",
            baseName: "campaigns",
            download: (format: "xlsx" | "csv") => campaignAnalyticsApi.exportCampaigns(campaignParams(filters, timeZone), format)
          }
        ]
      : []),
    ...(canExport
      ? view.exports.map((item) => ({
          label: t(item.labelKey),
          path: item.path,
          days: item.usesDays ? days : undefined,
          baseName: `${view.id}-report${item.usesDays ? `-${days}d` : ""}`
        }))
      : [])
  ];

  const filtersDirty =
    filters.preset !== DEFAULT_REPORT_FILTERS.preset ||
    filters.compare ||
    Boolean(filters.channelId || filters.teamId || filters.memberId || filters.campaignStatus || filters.campaignSearch || filters.dateFrom || filters.dateTo);

  const viewProps: ViewProps = { days, filters, timeZone, perms, goTo, onTimeZone: setTimeZone };
  const content: Record<ReportViewId, () => ReactNode> = {
    overview: () => <OverviewView {...viewProps} />,
    status: () => <ConversationsStatusView {...viewProps} />,
    engagement: () => <EngagementView {...viewProps} />,
    performance: () => <AgentsView {...viewProps} />,
    audit: () => <AuditView {...viewProps} />,
    teams: () => <TeamsView {...viewProps} />,
    results: () => <CampaignResultsView {...viewProps} patchFilters={patchFilters} />,
    roi: () => <RoiView {...viewProps} />,
    customers: () => <CustomersView {...viewProps} />,
    inactivity: () => <InactivityView {...viewProps} />,
    names: () => <NamesView />,
    compliance: () => <ComplianceView />,
    channels: () => <ChannelsView {...viewProps} />,
    sales: () => <SalesView />,
    ai: () => <AiView {...viewProps} />,
    automations: () => <AutomationsView {...viewProps} />,
    quickReplies: () => <QuickRepliesView />,
    knowledge: () => <KnowledgeView />,
    catalog: () => <CatalogView />
  };

  return (
    <main className="page reports-page">
      <div className="cmp-dashboard rp" dir={i18n.dir()}>
        <header className="cmp-header">
          <div className="cmp-header-text">
            <h1>{t("pages.reports")}</h1>
            <p>{t("reportsUi.subtitle")}</p>
          </div>
          <div className="cmp-header-actions">
            <button
              type="button"
              className="cmp-btn cmp-btn-ghost"
              onClick={() => void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] === "reports" || query.queryKey[0] === "campaigns" })}
            >
              <CIcon name="refresh" size={16} />
              <span className="cmp-btn-text">{t("reportsUi.refresh")}</span>
            </button>
            <Link to="/analytics" className="cmp-btn cmp-btn-ghost">
              <CIcon name="report" size={16} />
              <span className="cmp-btn-text">{t("reportsUi.analytics")}</span>
            </Link>
            <ExportMenu items={exportItems} />
          </div>
        </header>

        <nav className="rp-tabs" aria-label={t("pages.reports")}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`rp-tab${item.id === tab.id ? " is-active" : ""}`}
              aria-current={item.id === tab.id ? "page" : undefined}
              onClick={() => goTo(item.id)}
            >
              <CIcon name={item.icon} size={16} />
              <span>{t(`reportsUi.tabs.${item.id}`)}</span>
            </button>
          ))}
        </nav>

        <section className="rp-filters" aria-label={t("reportsUi.period.label")}>
          {view.period !== "none" ? (
            <>
              <label className="cmp-select rp-period">
                <CIcon name="calendar" size={15} />
                <select
                  value={shownPreset}
                  aria-label={t("reportsUi.period.label")}
                  onChange={(event) => patchFilters({ preset: event.target.value as PeriodPreset })}
                >
                  {!presets.includes(shownPreset) && <option value={shownPreset}>{presetLabel(shownPreset)}</option>}
                  {presets.map((preset) => (
                    <option key={preset} value={preset}>
                      {presetLabel(preset)}
                    </option>
                  ))}
                </select>
              </label>
              {view.period === "range" && filters.preset === "custom" && (
                <div className="rp-dates">
                  <label>
                    <span>{t("reportsUi.period.from")}</span>
                    <input type="date" value={filters.dateFrom} max={filters.dateTo || undefined} onChange={(event) => patchFilters({ dateFrom: event.target.value })} />
                  </label>
                  <label>
                    <span>{t("reportsUi.period.to")}</span>
                    <input type="date" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={(event) => patchFilters({ dateTo: event.target.value })} />
                  </label>
                </div>
              )}
            </>
          ) : (
            <span className="rp-filter-note">
              <CIcon name="info" size={15} />
              {t("reportsUi.period.notApplicable")}
            </span>
          )}

          {isScoped && (
            <>
              <label className="cmp-select">
                <select value={filters.channelId} aria-label={t("reportsUi.filters.channel")} onChange={(event) => patchFilters({ channelId: event.target.value })}>
                  <option value="">{t("reportsUi.filters.allChannels")}</option>
                  {(accounts.data ?? []).filter((item) => item.channel_id).map((item) => (
                    <option key={item.channel_id} value={item.channel_id}>
                      {[item.verified_name || item.channel_name, item.display_phone_number].filter(Boolean).join(" · ") || item.channel_id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cmp-select">
                <select value={filters.teamId} aria-label={t("reportsUi.filters.team")} onChange={(event) => patchFilters({ teamId: event.target.value, memberId: "" })}>
                  <option value="">{t("reportsUi.filters.allTeams")}</option>
                  {(teamOptions.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>
              <label className="cmp-select">
                <select value={filters.memberId} aria-label={t("reportsUi.filters.employee")} onChange={(event) => patchFilters({ memberId: event.target.value })}>
                  <option value="">{t("reportsUi.filters.allEmployees")}</option>
                  {(people.data?.agents ?? []).map((item) => (
                    <option key={item.membership_id} value={item.membership_id}>{item.user_name}</option>
                  ))}
                </select>
              </label>
            </>
          )}

          {isResults && (
            <>
              <label className="cmp-search rp-search">
                <CIcon name="search" size={16} />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder={t("reportsUi.filters.searchCampaign")}
                  aria-label={t("reportsUi.filters.searchCampaign")}
                />
              </label>
              <label className="cmp-select">
                <select value={filters.channelId} aria-label={t("reportsUi.filters.channel")} onChange={(event) => patchFilters({ channelId: event.target.value })}>
                  <option value="">{t("reportsUi.filters.allChannels")}</option>
                  {(accounts.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {[item.verified_name || item.channel_name, item.display_phone_number].filter(Boolean).join(" · ") || item.id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cmp-select">
                <select value={filters.campaignStatus} aria-label={t("reportsUi.filters.status")} onChange={(event) => patchFilters({ campaignStatus: event.target.value })}>
                  <option value="">{t("reportsUi.filters.allStatuses")}</option>
                  {CAMPAIGN_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {statusLabel(status)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {COMPARE_VIEWS.includes(view.id) && (
            <label className={`rp-toggle${filters.compare ? " is-on" : ""}`}>
              <input type="checkbox" checked={filters.compare} onChange={(event) => patchFilters({ compare: event.target.checked })} />
              <span className="rp-toggle-track" aria-hidden="true" />
              {t("reportsUi.filters.compare")}
            </label>
          )}

          <span className="rp-filters-end">
            {view.period !== "none" && <span className="rp-tz">{t("reportsUi.period.timezone", { tz: timeZone })}</span>}
            {filtersDirty && (
              <button
                type="button"
                className="cmp-btn cmp-btn-sm cmp-btn-ghost"
                onClick={() => {
                  setFilters(DEFAULT_REPORT_FILTERS);
                  setSearchInput("");
                }}
              >
                <CIcon name="reset" size={14} />
                <span className="cmp-btn-text">{t("reportsUi.filters.reset")}</span>
              </button>
            )}
          </span>
        </section>

        {view.period === "rolling" && !rolling.supported && (
          <Note tone="warn">
            {t("reportsUi.period.fallback", { selected: t(`reportsUi.period.${filters.preset}`), shown: presetLabel(shownPreset) })}
          </Note>
        )}

        {tab.views.length > 1 && (
          <div className="cmp-segmented rp-views" role="tablist">
            {tab.views.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === view.id}
                className={item.id === view.id ? "is-active" : ""}
                onClick={() => goTo(tab.id, item.id)}
              >
                {t(`reportsUi.views.${item.id}`)}
              </button>
            ))}
          </div>
        )}

        <div className="rp-body" key={`${tab.id}:${view.id}`}>
          {content[view.id]()}
        </div>
      </div>
    </main>
  );
}
