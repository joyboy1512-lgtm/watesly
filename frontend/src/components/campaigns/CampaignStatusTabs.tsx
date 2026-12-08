import { useTranslation } from "react-i18next";
import { CIcon } from "./CampaignIcons";
import CampaignPopover from "./CampaignPopover";
import { STATUS_META, formatNumber, statusLabel } from "./campaignUi";

const PRIMARY = ["running", "scheduled", "completed", "draft", "failed"];
const MORE = ["completed_with_errors", "paused", "cancelled"];

export function CampaignViewSwitcher({
  view,
  onChange
}: {
  view: "table" | "calendar";
  onChange: (view: "table" | "calendar") => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="cmp-view-switch" role="tablist">
      <button type="button" role="tab" aria-selected={view === "table"} className={view === "table" ? "is-active" : ""} onClick={() => onChange("table")}>
        <CIcon name="table" size={16} />
        {t("campaignsUi.view.table")}
      </button>
      <button type="button" role="tab" aria-selected={view === "calendar"} className={view === "calendar" ? "is-active" : ""} onClick={() => onChange("calendar")}>
        <CIcon name="calendar" size={16} />
        {t("campaignsUi.view.calendar")}
      </button>
    </div>
  );
}

export default function CampaignStatusTabs({
  counts,
  total,
  active,
  onChange
}: {
  counts?: Record<string, number>;
  total?: number;
  active: string[];
  onChange: (statuses: string[]) => void;
}) {
  const { t } = useTranslation();
  const current = active.length === 1 ? active[0] : active.length === 0 ? "all" : "multi";
  const count = (status: string) => (counts ? formatNumber(counts[status] ?? 0) : "…");
  const moreActive = MORE.includes(current);

  return (
    <div className="cmp-status-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={current === "all"}
        className={`cmp-status-tab tone-all${current === "all" ? " is-active" : ""}`}
        onClick={() => onChange([])}
      >
        {t("campaignsUi.tabs.all")} ({counts ? formatNumber(total ?? 0) : "…"})
      </button>
      {PRIMARY.map((status) => (
        <button
          key={status}
          type="button"
          role="tab"
          aria-selected={current === status}
          className={`cmp-status-tab tone-${STATUS_META[status].tone}${current === status ? " is-active" : ""}`}
          onClick={() => onChange([status])}
        >
          {statusLabel(status)} ({count(status)})
        </button>
      ))}
      <CampaignPopover
        align="end"
        portal
        trigger={({ toggle, open }) => (
          <button
            type="button"
            className={`cmp-status-tab tone-more${moreActive ? " is-active" : ""}`}
            aria-expanded={open}
            onClick={toggle}
          >
            {moreActive ? `${statusLabel(current)} (${count(current)})` : t("campaignsUi.tabs.more")}
            <CIcon name="chevronDown" size={14} />
          </button>
        )}
      >
        {(close) => (
          <ul className="cmp-menu">
            {MORE.map((status) => (
              <li key={status}>
                <button
                  type="button"
                  className={current === status ? "is-active" : ""}
                  onClick={() => {
                    onChange([status]);
                    close();
                  }}
                >
                  <span className={`cmp-dot tone-${STATUS_META[status].tone}`} />
                  {statusLabel(status)}
                  <span className="cmp-menu-count">{count(status)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CampaignPopover>
    </div>
  );
}
