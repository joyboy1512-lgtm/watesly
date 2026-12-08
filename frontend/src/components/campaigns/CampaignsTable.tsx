import { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CampaignRow, SortField } from "./campaignAnalytics";
import { CIcon, WhatsAppGlyph } from "./CampaignIcons";
import CampaignPopover from "./CampaignPopover";
import { availableActions, type CampaignActionId, type CampaignPermissions } from "./campaignActions";
import {
  STATUS_META,
  type ColumnId,
  formatDate,
  formatNumber,
  formatRate,
  formatTime,
  shortId,
  statusLabel
} from "./campaignUi";

export { availableActions, type CampaignActionId, type CampaignPermissions };

const ACTION_ICONS: Record<CampaignActionId, Parameters<typeof CIcon>[0]["name"]> = {
  details: "eye",
  report: "report",
  preview: "file",
  duplicate: "copy",
  startDraft: "play",
  pause: "pause",
  resume: "play",
  cancel: "cancel",
  retryFailed: "refresh",
  followUp: "send",
  archive: "archive",
  unarchive: "restore",
  deleteDraft: "trash",
  exportRecipients: "download"
};
const DANGER = new Set<CampaignActionId>(["cancel", "deleteDraft"]);
const ACTION_LABEL: Record<CampaignActionId, string> = {
  details: "viewDetails",
  report: "viewReport",
  preview: "previewMessage",
  duplicate: "duplicate",
  startDraft: "startDraft",
  pause: "pause",
  resume: "resume",
  cancel: "cancel",
  retryFailed: "retryFailed",
  followUp: "followUp",
  archive: "archive",
  unarchive: "unarchive",
  deleteDraft: "deleteDraft",
  exportRecipients: "exportRecipients"
};

export function CampaignActionsMenu({
  row,
  perms,
  onAction,
  busy,
  align = "end",
  triggerClassName = "cmp-icon-btn"
}: {
  row: CampaignRow;
  perms: CampaignPermissions;
  onAction: (action: CampaignActionId, row: CampaignRow) => void;
  busy?: boolean;
  align?: "start" | "end";
  triggerClassName?: string;
}) {
  const { t } = useTranslation();
  const actions = availableActions(row, perms);
  const groups: CampaignActionId[][] = [
    actions.filter((a) => ["details", "report", "preview"].includes(a)),
    actions.filter((a) => ["duplicate", "startDraft", "pause", "resume", "retryFailed", "followUp"].includes(a)),
    actions.filter((a) => ["exportRecipients", "archive", "unarchive"].includes(a)),
    actions.filter((a) => ["cancel", "deleteDraft"].includes(a))
  ].filter((group) => group.length);
  return (
    <CampaignPopover
      align={align}
      portal
      trigger={({ toggle, open }) => (
        <button type="button" className={triggerClassName} onClick={toggle} aria-expanded={open} aria-label={t("campaignsUi.columns.actions")} disabled={busy}>
          <CIcon name="more" size={18} />
        </button>
      )}
    >
      {(close) => (
        <ul className="cmp-menu cmp-action-menu">
          {groups.map((group, index) => (
            <li key={index} className="cmp-menu-group">
              <ul>
                {group.map((action) => (
                  <li key={action}>
                    <button
                      type="button"
                      className={DANGER.has(action) ? "is-danger" : ""}
                      onClick={() => {
                        close();
                        onAction(action, row);
                      }}
                    >
                      <CIcon name={ACTION_ICONS[action]} size={15} />
                      {t(`campaignsUi.actions.${ACTION_LABEL[action]}`)}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </CampaignPopover>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_META[status]?.tone ?? "gray";
  return <span className={`cmp-status-badge tone-${tone}`}>{statusLabel(status)}</span>;
}

function SortHeader({
  label,
  field,
  sort,
  order,
  onSort,
  className
}: {
  label: string;
  field?: SortField;
  sort: SortField;
  order: "asc" | "desc";
  onSort: (field: SortField) => void;
  className?: string;
}) {
  if (!field) return <th className={className}>{label}</th>;
  const active = sort === field;
  return (
    <th className={className} aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className={`cmp-sort${active ? " is-active" : ""}`} onClick={() => onSort(field)}>
        {label}
        <CIcon name={active && order === "asc" ? "chevronUp" : "chevronDown"} size={12} />
      </button>
    </th>
  );
}

const NUMERIC: ColumnId[] = ["recipients", "sent", "delivered", "read", "replies", "failed", "pending", "skipped", "delivery_rate", "read_rate", "reply_rate"];
const SORTABLE: Partial<Record<ColumnId, SortField>> = {
  name: "name",
  recipients: "recipients",
  sent: "sent",
  delivered: "delivered",
  read: "read",
  failed: "failed",
  status: "status",
  created_at: "created_at",
  scheduled_at: "scheduled_at",
  started_at: "started_at",
  completed_at: "completed_at"
};

/** Counts are only meaningful once sending started; drafts/scheduled show a dash. */
function hasSendData(row: CampaignRow) {
  return !["draft", "scheduled"].includes(row.status) || row.metrics.sent + row.metrics.failed > 0;
}

function DateCell({ value, timeZone }: { value: string | null; timeZone?: string }) {
  if (!value) return <span className="cmp-muted">—</span>;
  return (
    <span className="cmp-date-cell">
      <span>{formatDate(value, timeZone)}</span>
      <small>{formatTime(value, timeZone)}</small>
    </span>
  );
}

export default function CampaignsTable({
  rows,
  columns,
  sort,
  order,
  onSort,
  selected,
  onToggleSelect,
  onToggleAll,
  onOpen,
  activeId,
  perms,
  onAction,
  busyId,
  timeZone,
  loading,
  pageSize,
  footer,
  emptyState
}: {
  rows: CampaignRow[];
  columns: ColumnId[];
  sort: SortField;
  order: "asc" | "desc";
  onSort: (field: SortField) => void;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleAll: (ids: string[], checked: boolean) => void;
  onOpen: (row: CampaignRow) => void;
  activeId: string | null;
  perms: CampaignPermissions;
  onAction: (action: CampaignActionId, row: CampaignRow) => void;
  busyId: string | null;
  timeZone?: string;
  loading: boolean;
  pageSize: number;
  footer?: ReactNode;
  emptyState?: ReactNode;
}) {
  const { t } = useTranslation();
  const c = (key: string) => t(`campaignsUi.columns.${key}`);
  const allChecked = rows.length > 0 && rows.every((row) => selected.has(row.id));

  const cell = (column: ColumnId, row: CampaignRow): ReactNode => {
    const m = row.metrics;
    const live = hasSendData(row);
    const num = (value: number) => (live ? formatNumber(value) : <span className="cmp-muted">—</span>);
    switch (column) {
      case "name":
        return (
          <button type="button" className="cmp-name-link" onClick={() => onOpen(row)}>
            <span className="cmp-name-icon" aria-hidden="true">
              <CIcon name={row.status === "scheduled" ? "calendar" : row.status === "failed" ? "alert" : "megaphone"} size={15} />
            </span>
            <span className="cmp-name-text" title={row.name}>{row.name}</span>
            {row.parent_campaign_id && <span className="cmp-mini-tag">{t("campaignsUi.table.followUp")}</span>}
            {row.archived_at && <span className="cmp-mini-tag is-gray">{t("campaignsUi.table.archived")}</span>}
          </button>
        );
      case "channel":
        return (
          <span
            className="cmp-channel"
            data-tip={[row.channel.name, row.channel.display_phone_number].filter(Boolean).join(" · ")}
            tabIndex={0}
            aria-label={[row.channel.name, row.channel.display_phone_number].filter(Boolean).join(" · ")}
          >
            <WhatsAppGlyph size={20} />
          </span>
        );
      case "template":
        return <span className="cmp-ellipsis" title={row.template.name ?? ""}>{row.template.name ?? "—"}</span>;
      case "recipients":
        return formatNumber(m.recipients);
      case "sent":
        return num(m.sent);
      case "delivered":
        return num(m.delivered);
      case "read":
        return num(m.read);
      case "failed":
        return live ? <span className={m.failed ? "cmp-danger-text" : ""}>{formatNumber(m.failed)}</span> : <span className="cmp-muted">—</span>;
      case "pending":
        return formatNumber(m.pending);
      case "skipped":
        return formatNumber(m.skipped);
      case "replies":
      case "reply_rate":
        return (
          <span className="cmp-muted" data-tip={t("campaignsUi.table.replyNA")} tabIndex={0} aria-label={t("campaignsUi.table.replyNA")}>
            —
          </span>
        );
      case "delivery_rate":
        return formatRate(m.delivery_rate);
      case "read_rate":
        return formatRate(m.read_rate);
      case "status":
        return <StatusBadge status={row.status} />;
      case "created_at":
        return <DateCell value={row.created_at} timeZone={timeZone} />;
      case "scheduled_at":
        return <DateCell value={row.scheduled_at} timeZone={timeZone} />;
      case "started_at":
        return <DateCell value={row.started_at} timeZone={timeZone} />;
      case "completed_at":
        return <DateCell value={row.completed_at} timeZone={timeZone} />;
      case "created_by":
        return row.created_by_name ?? "—";
      case "id":
        return <code className="cmp-id" dir="ltr">{shortId(row.id)}</code>;
      default:
        return null;
    }
  };

  return (
    <div className="cmp-table-card">
      <div className="cmp-table-scroll">
        <table className="cmp-table">
          <thead>
            <tr>
              <th className="cmp-col-check">
                <input
                  type="checkbox"
                  checked={allChecked}
                  aria-label={t("campaignsUi.table.selectAll")}
                  onChange={(event) => onToggleAll(rows.map((row) => row.id), event.target.checked)}
                />
              </th>
              {columns.map((column) => (
                <SortHeader
                  key={column}
                  label={c(column)}
                  field={SORTABLE[column]}
                  sort={sort}
                  order={order}
                  onSort={onSort}
                  className={`col-${column}${NUMERIC.includes(column) ? " is-num" : ""}${column === "name" ? " cmp-sticky-name" : ""}`}
                />
              ))}
              <th className="cmp-col-actions cmp-sticky-actions">{c("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0
              ? Array.from({ length: Math.min(pageSize, 8) }).map((_, index) => (
                  <tr key={`sk-${index}`} className="cmp-skeleton-row">
                    <td className="cmp-col-check"><span className="cmp-skel cmp-skel-box" /></td>
                    {columns.map((column) => (
                      <td key={column} className={column === "name" ? "cmp-sticky-name" : ""}>
                        <span className="cmp-skel cmp-skel-line" />
                      </td>
                    ))}
                    <td className="cmp-sticky-actions"><span className="cmp-skel cmp-skel-box" /></td>
                  </tr>
                ))
              : rows.map((row) => (
                  <tr
                    key={row.id}
                    className={`${activeId === row.id ? "is-active" : ""}${row.status === "running" ? " is-running" : ""}`}
                  >
                    <td className="cmp-col-check">
                      <input type="checkbox" checked={selected.has(row.id)} aria-label={t("campaignsUi.table.selectRow")} onChange={() => onToggleSelect(row.id)} />
                    </td>
                    {columns.map((column) => (
                      <td
                        key={column}
                        data-label={c(column)}
                        className={`col-${column}${NUMERIC.includes(column) ? " is-num" : ""}${column === "name" ? " cmp-sticky-name" : ""}`}
                      >
                        {cell(column, row)}
                      </td>
                    ))}
                    <td className="cmp-col-actions cmp-sticky-actions">
                      <div className="cmp-row-actions">
                        <button type="button" className="cmp-icon-btn" aria-label={t("campaignsUi.actions.viewDetails")} title={t("campaignsUi.actions.viewDetails")} onClick={() => onOpen(row)}>
                          <CIcon name="eye" size={17} />
                        </button>
                        <CampaignActionsMenu row={row} perms={perms} onAction={onAction} busy={busyId === row.id} />
                      </div>
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && emptyState}
      </div>
      {footer}
    </div>
  );
}
