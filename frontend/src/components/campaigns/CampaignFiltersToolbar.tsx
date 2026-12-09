import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CampaignFilterState, DatePreset } from "./campaignAnalytics";
import { CAMPAIGN_STATUSES, DEFAULT_FILTERS } from "./campaignAnalytics";
import { CIcon } from "./CampaignIcons";
import CampaignPopover from "./CampaignPopover";
import { ALL_COLUMNS, type ColumnId, statusLabel } from "./campaignUi";

export type FilterOption = { id: string; label: string };

const DATE_PRESETS: DatePreset[] = ["today", "yesterday", "last7", "last30", "thisMonth", "lastMonth", "all", "custom"];
const ALWAYS_VISIBLE: ColumnId[] = ["name"];

export function countActiveFilters(filters: CampaignFilterState) {
  let count = 0;
  if (filters.search.trim()) count++;
  if (filters.statuses.length) count++;
  if (filters.whatsappAccountIds.length) count++;
  if (filters.templateIds.length) count++;
  if (filters.createdByUserId) count++;
  if (filters.campaignId.trim()) count++;
  if (filters.errorText.trim()) count++;
  if (filters.datePreset !== DEFAULT_FILTERS.datePreset) count++;
  if (filters.archive !== DEFAULT_FILTERS.archive) count++;
  return count;
}

function ColumnSettings({
  order,
  visible,
  onChange,
  onReset
}: {
  order: ColumnId[];
  visible: ColumnId[];
  onChange: (order: ColumnId[], visible: ColumnId[]) => void;
  onReset: () => void;
}) {
  const { t } = useTranslation();
  const move = (id: ColumnId, delta: number) => {
    const index = order.indexOf(id);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next, visible);
  };
  return (
    <div className="cmp-columns-panel">
      <div className="cmp-panel-head">
        <strong>{t("campaignsUi.columns.title")}</strong>
        <button type="button" className="cmp-link-button" onClick={onReset}>
          {t("campaignsUi.columns.reset")}
        </button>
      </div>
      <ul>
        {order.filter((id) => ALL_COLUMNS.includes(id)).map((id, index) => (
          <li key={id}>
            <label>
              <input
                type="checkbox"
                checked={visible.includes(id)}
                disabled={ALWAYS_VISIBLE.includes(id)}
                onChange={(event) =>
                  onChange(order, event.target.checked ? [...visible, id] : visible.filter((item) => item !== id))
                }
              />
              {t(`campaignsUi.columns.${id}`)}
            </label>
            <span className="cmp-move">
              <button type="button" aria-label={t("campaignsUi.columns.moveUp")} disabled={index === 0} onClick={() => move(id, -1)}>
                <CIcon name="chevronUp" size={14} />
              </button>
              <button
                type="button"
                aria-label={t("campaignsUi.columns.moveDown")}
                disabled={index === order.length - 1}
                onClick={() => move(id, 1)}
              >
                <CIcon name="chevronDown" size={14} />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function CampaignFiltersToolbar({
  filters,
  searchInput,
  onSearchInput,
  onChange,
  onReset,
  channels,
  templates,
  creators,
  columnOrder,
  visibleColumns,
  onColumnsChange,
  onColumnsReset,
  selectedCount,
  onExport,
  exporting
}: {
  filters: CampaignFilterState;
  searchInput: string;
  onSearchInput: (value: string) => void;
  onChange: (patch: Partial<CampaignFilterState>) => void;
  onReset: () => void;
  channels: FilterOption[];
  templates: FilterOption[];
  creators: FilterOption[];
  columnOrder: ColumnId[];
  visibleColumns: ColumnId[];
  onColumnsChange: (order: ColumnId[], visible: ColumnId[]) => void;
  onColumnsReset: () => void;
  selectedCount: number;
  onExport: (format: "csv" | "xlsx", scope: "selected" | "all") => void;
  exporting: boolean;
}) {
  const { t } = useTranslation();
  const f = (key: string, opts?: Record<string, unknown>) => t(`campaignsUi.filters.${key}`, opts);
  const [draft, setDraft] = useState({ createdByUserId: filters.createdByUserId, campaignId: filters.campaignId, errorText: filters.errorText, archive: filters.archive });
  const [customOpen, setCustomOpen] = useState(false);
  const [customRange, setCustomRange] = useState({ from: filters.dateFrom, to: filters.dateTo });

  useEffect(() => {
    setDraft({ createdByUserId: filters.createdByUserId, campaignId: filters.campaignId, errorText: filters.errorText, archive: filters.archive });
  }, [filters.createdByUserId, filters.campaignId, filters.errorText, filters.archive]);

  const advancedCount =
    (filters.createdByUserId ? 1 : 0) + (filters.campaignId ? 1 : 0) + (filters.errorText ? 1 : 0) + (filters.archive !== "active" ? 1 : 0);
  const active = countActiveFilters(filters);
  const presetLabel = (preset: DatePreset) =>
    preset === "all"
      ? f("dateAll")
      : preset === "custom" && filters.datePreset === "custom" && (filters.dateFrom || filters.dateTo)
        ? `${filters.dateFrom || "…"} → ${filters.dateTo || "…"}`
        : f(preset);

  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.search.trim()) chips.push({ key: "search", label: `“${filters.search.trim()}”`, clear: () => { onSearchInput(""); onChange({ search: "" }); } });
  if (filters.statuses.length) chips.push({ key: "status", label: filters.statuses.map(statusLabel).join("، "), clear: () => onChange({ statuses: [] }) });
  if (filters.whatsappAccountIds.length)
    chips.push({ key: "channel", label: channels.find((c) => c.id === filters.whatsappAccountIds[0])?.label ?? f("allChannels"), clear: () => onChange({ whatsappAccountIds: [] }) });
  if (filters.templateIds.length)
    chips.push({ key: "template", label: templates.find((c) => c.id === filters.templateIds[0])?.label ?? f("allTemplates"), clear: () => onChange({ templateIds: [] }) });
  if (filters.createdByUserId)
    chips.push({ key: "creator", label: `${f("createdBy")}: ${creators.find((c) => c.id === filters.createdByUserId)?.label ?? "…"}`, clear: () => onChange({ createdByUserId: "" }) });
  if (filters.campaignId) chips.push({ key: "cid", label: `${f("campaignId")}: ${filters.campaignId}`, clear: () => onChange({ campaignId: "" }) });
  if (filters.errorText) chips.push({ key: "err", label: `${f("errorText")}: ${filters.errorText}`, clear: () => onChange({ errorText: "" }) });
  if (filters.archive !== "active")
    chips.push({ key: "archive", label: filters.archive === "archived" ? f("archiveArchived") : f("archiveAll"), clear: () => onChange({ archive: "active" }) });
  if (filters.datePreset !== DEFAULT_FILTERS.datePreset)
    chips.push({ key: "date", label: presetLabel(filters.datePreset), clear: () => onChange({ datePreset: DEFAULT_FILTERS.datePreset }) });

  return (
    <div className="cmp-toolbar-wrap">
      <div className="cmp-toolbar">
        <label className="cmp-search">
          <CIcon name="search" size={16} />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => onSearchInput(event.target.value)}
            placeholder={f("search")}
            aria-label={f("search")}
          />
        </label>

        <CampaignPopover
          open={customOpen}
          onOpenChange={setCustomOpen}
          align="start"
          trigger={() => (
            <label className="cmp-select cmp-select-date">
              <CIcon name="calendar" size={16} />
              <select
                value={filters.datePreset}
                aria-label={f("custom")}
                onChange={(event) => {
                  const preset = event.target.value as DatePreset;
                  if (preset === "custom") {
                    setCustomRange({ from: filters.dateFrom, to: filters.dateTo });
                    setCustomOpen(true);
                    return;
                  }
                  onChange({ datePreset: preset });
                }}
              >
                {DATE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {presetLabel(preset)}
                  </option>
                ))}
              </select>
              <CIcon name="chevronDown" size={16} />
            </label>
          )}
        >
          {(close) => (
            <form
              className="cmp-custom-range"
              onSubmit={(event) => {
                event.preventDefault();
                onChange({ datePreset: "custom", dateFrom: customRange.from, dateTo: customRange.to });
                close();
              }}
            >
              <label>
                {f("from")}
                <input type="date" value={customRange.from} max={customRange.to || undefined} onChange={(e) => setCustomRange((r) => ({ ...r, from: e.target.value }))} />
              </label>
              <label>
                {f("to")}
                <input type="date" value={customRange.to} min={customRange.from || undefined} onChange={(e) => setCustomRange((r) => ({ ...r, to: e.target.value }))} />
              </label>
              <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={!customRange.from && !customRange.to}>
                {f("apply")}
              </button>
            </form>
          )}
        </CampaignPopover>

        <label className="cmp-select cmp-secondary-filter">
          <select
            value={filters.whatsappAccountIds[0] ?? ""}
            aria-label={f("allChannels")}
            onChange={(event) => onChange({ whatsappAccountIds: event.target.value ? [event.target.value] : [] })}
          >
            <option value="">{f("allChannels")}</option>
            {channels.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <CIcon name="chevronDown" size={16} />
        </label>

        <label className="cmp-select cmp-secondary-filter">
          <select
            value={filters.statuses.length === 1 ? filters.statuses[0] : ""}
            aria-label={f("allStatuses")}
            onChange={(event) => onChange({ statuses: event.target.value ? [event.target.value] : [] })}
          >
            <option value="">{f("allStatuses")}</option>
            {CAMPAIGN_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>
          <CIcon name="chevronDown" size={16} />
        </label>

        <label className="cmp-select cmp-secondary-filter">
          <select
            value={filters.templateIds[0] ?? ""}
            aria-label={f("allTemplates")}
            onChange={(event) => onChange({ templateIds: event.target.value ? [event.target.value] : [] })}
          >
            <option value="">{f("allTemplates")}</option>
            {templates.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <CIcon name="chevronDown" size={16} />
        </label>

        <span className="cmp-toolbar-spacer" />

        <CampaignPopover
          portal
          align="end"
          trigger={({ toggle, open }) => (
            <button type="button" className={`cmp-btn cmp-btn-ghost${advancedCount ? " has-badge" : ""}`} onClick={toggle} aria-expanded={open}>
              <CIcon name="filter" size={16} />
              {f("filters")}
              {advancedCount > 0 && <span className="cmp-badge">{advancedCount}</span>}
            </button>
          )}
          panelClassName="cmp-advanced-panel"
        >
          {(close) => (
            <form
              className="cmp-advanced"
              onSubmit={(event) => {
                event.preventDefault();
                onChange(draft);
                close();
              }}
            >
              <strong className="cmp-panel-title">{f("advanced")}</strong>
              <div className="cmp-mobile-only cmp-advanced-mobile">
                <label>
                  {f("allChannels")}
                  <select value={filters.whatsappAccountIds[0] ?? ""} onChange={(event) => onChange({ whatsappAccountIds: event.target.value ? [event.target.value] : [] })}>
                    <option value="">{f("allChannels")}</option>
                    {channels.map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {f("allTemplates")}
                  <select value={filters.templateIds[0] ?? ""} onChange={(event) => onChange({ templateIds: event.target.value ? [event.target.value] : [] })}>
                    <option value="">{f("allTemplates")}</option>
                    {templates.map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                {f("archive")}
                <select value={draft.archive} onChange={(event) => setDraft((d) => ({ ...d, archive: event.target.value as CampaignFilterState["archive"] }))}>
                  <option value="active">{f("archiveActive")}</option>
                  <option value="archived">{f("archiveArchived")}</option>
                  <option value="all">{f("archiveAll")}</option>
                </select>
              </label>
              <label>
                {f("createdBy")}
                <select value={draft.createdByUserId} onChange={(event) => setDraft((d) => ({ ...d, createdByUserId: event.target.value }))}>
                  <option value="">{f("anyone")}</option>
                  {creators.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </label>
              <label>
                {f("campaignId")}
                <input dir="ltr" value={draft.campaignId} placeholder="3f2a…" onChange={(event) => setDraft((d) => ({ ...d, campaignId: event.target.value.replace(/^cmp-/i, "") }))} />
              </label>
              <label>
                {f("errorText")}
                <input value={draft.errorText} placeholder={f("errorPlaceholder")} onChange={(event) => setDraft((d) => ({ ...d, errorText: event.target.value }))} />
              </label>
              <p className="cmp-hint">{f("dateBasis")}</p>
              <p className="cmp-hint">{f("unavailableFilters")}</p>
              <div className="cmp-advanced-actions">
                <button type="button" className="cmp-btn cmp-btn-ghost cmp-btn-sm" onClick={() => { onReset(); close(); }}>
                  {f("reset")}
                </button>
                <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm">
                  {f("apply")}
                </button>
              </div>
            </form>
          )}
        </CampaignPopover>

        <CampaignPopover
          align="end"
          trigger={({ toggle, open }) => (
            <button type="button" className="cmp-btn cmp-btn-ghost cmp-icon-only-sm" onClick={toggle} aria-expanded={open} title={f("columns")}>
              <CIcon name="columns" size={16} />
              <span className="cmp-btn-text">{f("columns")}</span>
            </button>
          )}
        >
          <ColumnSettings order={columnOrder} visible={visibleColumns} onChange={onColumnsChange} onReset={onColumnsReset} />
        </CampaignPopover>

        <CampaignPopover
          align="end"
          trigger={({ toggle, open }) => (
            <button type="button" className="cmp-btn cmp-btn-ghost cmp-icon-only-sm" onClick={toggle} aria-expanded={open} disabled={exporting} title={f("export")}>
              <CIcon name="download" size={16} />
              <span className="cmp-btn-text">{f("export")}</span>
            </button>
          )}
        >
          {(close) => (
            <ul className="cmp-menu">
              {selectedCount > 0 && (
                <>
                  <li className="cmp-menu-label">{f("exportSelected", { count: selectedCount })}</li>
                  <li><button type="button" onClick={() => { onExport("csv", "selected"); close(); }}>{f("exportCsv")}</button></li>
                  <li><button type="button" onClick={() => { onExport("xlsx", "selected"); close(); }}>{f("exportExcel")}</button></li>
                  <li className="cmp-menu-sep" />
                </>
              )}
              <li className="cmp-menu-label">{f("exportAll")}</li>
              <li><button type="button" onClick={() => { onExport("csv", "all"); close(); }}>{f("exportCsv")}</button></li>
              <li><button type="button" onClick={() => { onExport("xlsx", "all"); close(); }}>{f("exportExcel")}</button></li>
            </ul>
          )}
        </CampaignPopover>
      </div>

      {chips.length > 0 && (
        <div className="cmp-chips" aria-label={f("activeFilters")}>
          {chips.map((chip) => (
            <span key={chip.key} className="cmp-chip">
              {chip.label}
              <button type="button" onClick={chip.clear} aria-label="×">
                <CIcon name="x" size={12} />
              </button>
            </span>
          ))}
          {active > 0 && (
            <button type="button" className="cmp-link-button" onClick={onReset}>
              <CIcon name="reset" size={13} />
              {f("reset")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
