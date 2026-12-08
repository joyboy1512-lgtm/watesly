import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import { Link } from "react-router-dom";
import {
  campaignAnalyticsApi,
  campaignKeys,
  type ActivityEvent,
  type CampaignDetails,
  type CampaignRow,
  type RecipientFilter
} from "./campaignAnalytics";
import { CIcon, WhatsAppGlyph } from "./CampaignIcons";
import { PreviewSourceNote, WhatsAppBubble } from "./CampaignMessagePreview";
import { CampaignActionsMenu, StatusBadge, availableActions, type CampaignActionId, type CampaignPermissions } from "./CampaignsTable";
import {
  CHART_COLORS,
  RECIPIENT_STATUS_TONE,
  formatDateTime,
  formatNumber,
  formatRate,
  recipientStatusLabel,
  shortId,
  useDebouncedValue
} from "./campaignUi";

export type DrawerTab = "overview" | "message" | "recipients" | "logs";

const RECIPIENT_FILTERS: RecipientFilter[] = ["all", "sent", "delivered", "read", "failed", "skipped", "pending"];

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="cmp-info-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function OverviewTab({
  details,
  timeZone,
  onTab,
  perms,
  onAction
}: {
  details: CampaignDetails;
  timeZone?: string;
  onTab: (tab: DrawerTab) => void;
  perms: CampaignPermissions;
  onAction: (action: CampaignActionId, row: CampaignRow) => void;
}) {
  const { t } = useTranslation();
  const d = (key: string, opts?: Record<string, unknown>) => t(`campaignsUi.drawer.${key}`, opts);
  const f = (key: string) => t(`campaignsUi.drawer.fields.${key}`);
  const m = details.metrics;
  const notAvailable = <span className="cmp-muted">{f("notAvailable")}</span>;
  const notStored = <span className="cmp-muted" title={f("notStored")}>{f("notStored")}</span>;
  const dt = (value: string | null) => (value ? formatDateTime(value, timeZone) : notAvailable);
  const deliveredOnly = Math.max(m.delivered - m.read, 0);
  const sentOnly = Math.max(m.sent - m.delivered, 0);
  const slices = [
    { key: "read", value: m.read, color: CHART_COLORS.read },
    { key: "delivered", value: deliveredOnly, color: CHART_COLORS.delivered },
    { key: "sent", value: sentOnly, color: CHART_COLORS.sent },
    { key: "failed", value: m.failed, color: CHART_COLORS.failed },
    { key: "skipped", value: m.skipped, color: "#94a3b8" },
    { key: "pending", value: m.pending, color: "#cbd5e1" }
  ].filter((slice) => slice.value > 0);
  const progress = details.progress;
  const quick = availableActions(details, perms).filter((a) => ["pause", "resume", "startDraft", "retryFailed", "exportRecipients"].includes(a));

  return (
    <div className="cmp-drawer-overview">
      <section className="cmp-drawer-section">
        <h4>{d("info")}</h4>
        <dl className="cmp-info-grid">
          <InfoRow label={f("status")}><StatusBadge status={details.status} /></InfoRow>
          <InfoRow label={f("id")}><code dir="ltr" title={details.id}>{shortId(details.id)}</code></InfoRow>
          <InfoRow label={f("createdAt")}>{dt(details.created_at)}</InfoRow>
          <InfoRow label={f("scheduledAt")}>{details.scheduled_at ? dt(details.scheduled_at) : <span className="cmp-muted">{f("immediate")}</span>}</InfoRow>
          <InfoRow label={f("approvedAt")}>{dt(details.approved_at)}</InfoRow>
          <InfoRow label={f("startedAt")}>{dt(details.started_at)}</InfoRow>
          <InfoRow label={f("completedAt")}>{dt(details.completed_at)}</InfoRow>
          <InfoRow label={f("createdBy")}>{details.created_by_name ?? notAvailable}</InfoRow>
          <InfoRow label={f("approvedBy")}>{details.approved_by_name ?? notAvailable}</InfoRow>
          <InfoRow label={f("channel")}>
            <span className="cmp-inline-icon"><WhatsAppGlyph size={16} />{details.channel.name ?? "WhatsApp"}</span>
          </InfoRow>
          <InfoRow label={f("whatsappNumber")}><span dir="ltr">{details.channel.display_phone_number ?? "—"}</span></InfoRow>
          <InfoRow label={f("template")}>{details.template.name ?? "—"}</InfoRow>
          <InfoRow label={f("language")}>{details.template.language ?? "—"}</InfoRow>
          <InfoRow label={f("totalRecipients")}>{formatNumber(m.recipients)}</InfoRow>
          <InfoRow label={f("uniqueContacts")}>{formatNumber(details.unique_contacts)}</InfoRow>
          <InfoRow label={f("audience")}>{notStored}</InfoRow>
          <InfoRow label={f("labels")}>{notStored}</InfoRow>
          {details.parent_campaign && <InfoRow label={f("followUpOf")}>{details.parent_campaign.name}</InfoRow>}
          {details.cancelled_reason && <InfoRow label={f("cancelReason")}>{details.cancelled_reason}</InfoRow>}
        </dl>
      </section>

      <section className="cmp-drawer-section">
        <h4>{d("performance")}</h4>
        <div className="cmp-drawer-perf">
          <div className="cmp-drawer-donut">
            <ResponsiveContainer width="100%" height={150}>
              <PieChart>
                <Pie data={slices.length ? slices : [{ key: "empty", value: 1, color: "var(--line)" }]} dataKey="value" innerRadius={48} outerRadius={68} stroke="none" isAnimationActive={false}>
                  {(slices.length ? slices : [{ key: "empty", color: "var(--line)" }]).map((slice) => (
                    <Cell key={slice.key} fill={slice.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="cmp-donut-center">
              <strong>{formatRate(m.delivery_rate)}</strong>
              <small>{d("delivery")}</small>
            </div>
          </div>
          <ul className="cmp-perf-list">
            {[
              ["recipients", m.recipients, null],
              ["sent", m.sent, null],
              ["delivered", m.delivered, m.delivery_rate],
              ["read", m.read, m.read_rate],
              ["failed", m.failed, null],
              ["skipped", m.skipped, null],
              ["pending", m.pending, null]
            ].map(([key, value, rate]) => (
              <li key={key as string}>
                <span className={`cmp-dot dot-${key}`} />
                <span>{t(`campaignsUi.metrics.${key}`)}</span>
                <strong>{formatNumber(value as number)}</strong>
                {rate !== null && <small>{formatRate(rate as number | null)}</small>}
              </li>
            ))}
            <li className="is-na" title={t("campaignsUi.kpi.tipReply")}>
              <span className="cmp-dot dot-reply" />
              <span>{t("campaignsUi.metrics.replies")}</span>
              <strong>—</strong>
              <small>{t("campaignsUi.recipients.replyUnavailable")}</small>
            </li>
          </ul>
        </div>
        <div className="cmp-progress">
          <div className="cmp-progress-head">
            <span>{d("progress")}</span>
            <strong>{progress.percent === null ? "—" : formatRate(progress.percent)}</strong>
          </div>
          <div className="cmp-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent ?? 0}>
            <span style={{ width: `${Math.min(progress.percent ?? 0, 100)}%` }} />
          </div>
          <small className="cmp-muted">{d("progressHint", { processed: formatNumber(progress.processed), total: formatNumber(progress.total) })}</small>
        </div>
      </section>

      <section className="cmp-drawer-section">
        <div className="cmp-section-head">
          <h4>{d("messagePreview")}</h4>
          <button type="button" className="cmp-link-button" onClick={() => onTab("message")}>
            {t("campaignsUi.drawer.tabs.message")}
            <CIcon name="chevronLeft" size={14} className="cmp-flip-ltr" />
          </button>
        </div>
        <MiniPreview campaignId={details.id} timeZone={timeZone} />
      </section>

      {quick.length > 0 && (
        <section className="cmp-drawer-section">
          <h4>{d("quickActions")}</h4>
          <div className="cmp-quick-actions">
            {quick.map((action) => (
              <button key={action} type="button" className="cmp-btn cmp-btn-ghost cmp-btn-sm" onClick={() => onAction(action, details)}>
                {t(`campaignsUi.actions.${action === "exportRecipients" ? "exportRecipients" : action}`)}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function MiniPreview({ campaignId, timeZone }: { campaignId: string; timeZone?: string }) {
  const query = useQuery({
    queryKey: campaignKeys.preview(campaignId),
    queryFn: ({ signal }) => campaignAnalyticsApi.preview(campaignId, undefined, signal),
    staleTime: 60_000
  });
  if (query.isLoading) return <div className="cmp-skel cmp-skel-block" />;
  if (!query.data) return null;
  return (
    <>
      <PreviewSourceNote preview={query.data} />
      <WhatsAppBubble preview={query.data} timeZone={timeZone} compact />
    </>
  );
}

function MessageTab({
  campaignId,
  recipientId,
  onClearRecipient,
  onPick,
  timeZone
}: {
  campaignId: string;
  recipientId?: string;
  onClearRecipient: () => void;
  onPick: () => void;
  timeZone?: string;
}) {
  const { t } = useTranslation();
  const m = (key: string) => t(`campaignsUi.message.${key}`);
  const query = useQuery({
    queryKey: campaignKeys.preview(campaignId, recipientId),
    queryFn: ({ signal }) => campaignAnalyticsApi.preview(campaignId, recipientId, signal),
    staleTime: 60_000
  });
  if (query.isLoading) return <div className="cmp-skel cmp-skel-block tall" />;
  if (query.isError || !query.data) return <p className="cmp-inline-error">{m("unavailable")}</p>;
  const preview = query.data;
  return (
    <div className="cmp-message-tab">
      <PreviewSourceNote preview={preview} />
      <dl className="cmp-info-grid is-compact">
        <InfoRow label={m("template")}>{preview.template_name ?? "—"}</InfoRow>
        <InfoRow label={m("language")}>{preview.language ?? "—"}</InfoRow>
        {preview.sent_at && <InfoRow label={m("sentAt")}>{formatDateTime(preview.sent_at, timeZone)}</InfoRow>}
        {preview.message_status && <InfoRow label={t("campaignsUi.recipients.status")}>{recipientStatusLabel(preview.message_status)}</InfoRow>}
      </dl>
      <WhatsAppBubble preview={preview} timeZone={timeZone} />
      <p className="cmp-hint">{m("readOnly")}</p>
      <div className="cmp-message-actions">
        {recipientId ? (
          <button type="button" className="cmp-btn cmp-btn-ghost cmp-btn-sm" onClick={onClearRecipient}>{m("backToSample")}</button>
        ) : (
          preview.is_historical && (
            <button type="button" className="cmp-btn cmp-btn-ghost cmp-btn-sm" onClick={onPick}>
              <CIcon name="users" size={14} />
              {m("pickRecipient")}
            </button>
          )
        )}
      </div>
    </div>
  );
}

function RecipientsTab({ campaignId, timeZone, onPreview }: { campaignId: string; timeZone?: string; onPreview: (recipientId: string) => void }) {
  const { t } = useTranslation();
  const r = (key: string, opts?: Record<string, unknown>) => t(`campaignsUi.recipients.${key}`, opts);
  const [status, setStatus] = useState<RecipientFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 350);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  useEffect(() => setPage(1), [status, search]);
  const params = { status: status === "all" ? undefined : status, search: search.trim() || undefined, page, page_size: pageSize };
  const query = useQuery({
    queryKey: campaignKeys.recipients(campaignId, params),
    queryFn: ({ signal }) => campaignAnalyticsApi.recipients(campaignId, params, signal),
    placeholderData: (previous) => previous
  });
  const data = query.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  const na = <span className="cmp-muted" title={r("timesNote")}>{r("notAvailable")}</span>;
  const time = (value: string | null) => (value ? <span dir="ltr">{formatDateTime(value, timeZone)}</span> : na);

  return (
    <div className="cmp-recipients-tab">
      <div className="cmp-recipient-filters" role="tablist">
        {RECIPIENT_FILTERS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={status === key} className={`cmp-pill${status === key ? " is-active" : ""}`} onClick={() => setStatus(key)}>
            {recipientStatusLabel(key)}
            <span>{formatNumber(data?.filter_counts?.[key] ?? 0)}</span>
          </button>
        ))}
      </div>
      <div className="cmp-recipient-toolbar">
        <label className="cmp-search is-small">
          <CIcon name="search" size={15} />
          <input type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder={r("search")} aria-label={r("search")} />
        </label>
      </div>
      <p className="cmp-hint">{r("timesNote")}</p>
      {query.isError && <p className="cmp-inline-error">{t("campaignsUi.table.error")}</p>}
      <ul className="cmp-recipient-list">
        {query.isLoading &&
          Array.from({ length: 5 }).map((_, index) => (
            <li key={index} className="cmp-recipient-card"><span className="cmp-skel cmp-skel-line" /><span className="cmp-skel cmp-skel-line short" /></li>
          ))}
        {data?.items.map((row) => (
          <li key={row.recipient_id} className="cmp-recipient-card">
            <div className="cmp-recipient-head">
              <div>
                <strong>{row.display_name || row.phone}</strong>
                <small dir="ltr">{row.phone}</small>
              </div>
              <span className={`cmp-status-badge tone-${RECIPIENT_STATUS_TONE[row.status] ?? "gray"}`}>{recipientStatusLabel(row.status)}</span>
            </div>
            <dl className="cmp-recipient-times">
              <div><dt>{r("sentAt")}</dt><dd>{time(row.sent_at)}</dd></div>
              <div><dt>{r("deliveredAt")}</dt><dd>{time(row.delivered_at)}</dd></div>
              <div><dt>{r("readAt")}</dt><dd>{time(row.read_at)}</dd></div>
              <div><dt>{r("replyAt")}</dt><dd><span className="cmp-muted" title={r("replyUnavailable")}>—</span></dd></div>
            </dl>
            {row.error_message && (
              <p className="cmp-recipient-error">
                <CIcon name="alert" size={13} />
                {row.error_code && <code dir="ltr">{row.error_code}</code>}
                {row.error_message}
              </p>
            )}
            <div className="cmp-recipient-actions">
              {row.has_message_snapshot && (
                <button type="button" className="cmp-link-button" onClick={() => onPreview(row.recipient_id)}>
                  <CIcon name="eye" size={13} />
                  {r("previewMessage")}
                </button>
              )}
              {row.conversation_id && (
                <Link className="cmp-link-button" to={`/inbox?conversation=${row.conversation_id}`}>
                  <CIcon name="reply" size={13} />
                  {r("openConversation")}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
      {data && data.items.length === 0 && <p className="cmp-empty-inline">{r("empty")}</p>}
      {data && data.total > pageSize && (
        <div className="cmp-mini-pager">
          <button type="button" className="cmp-icon-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label={t("campaignsUi.calendar.previous")}>
            <CIcon name="chevronRight" size={16} className="cmp-flip-ltr" />
          </button>
          <span>{r("showing", { shown: `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, data.total)}`, total: formatNumber(data.total) })}</span>
          <button type="button" className="cmp-icon-btn" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label={t("campaignsUi.calendar.next")}>
            <CIcon name="chevronLeft" size={16} className="cmp-flip-ltr" />
          </button>
        </div>
      )}
    </div>
  );
}

function eventLabel(event: ActivityEvent, t: (key: string, opts?: Record<string, unknown>) => string) {
  if (event.type === "message_error") return `${t("campaignsUi.logs.events.message_error")} — ${t("campaignsUi.logs.count", { count: event.count ?? 0 })}`;
  return t(`campaignsUi.logs.events.${event.type}`, { defaultValue: event.type });
}

function LogsTab({ campaignId, timeZone }: { campaignId: string; timeZone?: string }) {
  const { t } = useTranslation();
  const l = (key: string) => t(`campaignsUi.logs.${key}`);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const query = useQuery({
    queryKey: campaignKeys.logs(campaignId),
    queryFn: ({ signal }) => campaignAnalyticsApi.logs(campaignId, signal)
  });
  const events = (query.data?.events ?? []).filter((event) => !errorsOnly || ["message_error", "failed", "completed_with_errors", "cancelled"].includes(event.type));
  return (
    <div className="cmp-logs-tab">
      <p className="cmp-note is-gray"><CIcon name="info" size={14} />{l("note")}</p>
      <label className="cmp-check">
        <input type="checkbox" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} />
        {l("errorsOnly")}
      </label>
      {query.isLoading && <div className="cmp-skel cmp-skel-block" />}
      {query.isError && <p className="cmp-inline-error">{t("campaignsUi.table.error")}</p>}
      <ol className="cmp-timeline">
        {events.map((event, index) => {
          const isError = ["message_error", "failed"].includes(event.type);
          return (
            <li key={`${event.type}-${index}`} className={isError ? "is-error" : event.type === "completed_with_errors" ? "is-warn" : ""}>
              <span className="cmp-timeline-dot" />
              <div className="cmp-timeline-body">
                <div className="cmp-timeline-head">
                  <strong>{eventLabel(event, t)}</strong>
                  <time dir="ltr">{event.at ? formatDateTime(event.at, timeZone) : l("unknownTime")}</time>
                </div>
                <small className="cmp-muted">
                  {event.actor_kind === "system" ? l("system") : event.actor ?? l("user")}
                  {event.type === "created" && event.meta?.parent_campaign_id ? ` · ${l("createdAsFollowUp")}` : ""}
                  {event.type === "follow_up_created" && event.meta?.name ? ` · ${String(event.meta.name)}` : ""}
                </small>
                {event.type === "message_error" && (
                  <p className="cmp-timeline-error">
                    {event.error_code && <code dir="ltr">{event.error_code}</code>}
                    {event.explanation || event.error_message}
                  </p>
                )}
                {event.type === "cancelled" && event.description && <p className="cmp-timeline-error">{event.description}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {!query.isLoading && events.length === 0 && <p className="cmp-empty-inline">{l("empty")}</p>}
    </div>
  );
}

export default function CampaignDetailsDrawer({
  campaignId,
  tab,
  onTabChange,
  onClose,
  timeZone,
  perms,
  onAction,
  onDuplicate,
  onOpenReport,
  refetchInterval
}: {
  campaignId: string;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  timeZone?: string;
  perms: CampaignPermissions;
  onAction: (action: CampaignActionId, row: CampaignRow) => void;
  onDuplicate: (row: CampaignRow) => void;
  onOpenReport: (id: string) => void;
  refetchInterval: number | false;
}) {
  const { t } = useTranslation();
  const d = (key: string) => t(`campaignsUi.drawer.${key}`);
  const [previewRecipient, setPreviewRecipient] = useState<string | undefined>();
  const panelRef = useRef<HTMLElement>(null);
  const query = useQuery({
    queryKey: campaignKeys.details(campaignId),
    queryFn: ({ signal }) => campaignAnalyticsApi.details(campaignId, signal),
    refetchInterval: (q) => (q.state.data && ["running", "scheduled"].includes(q.state.data.status) ? refetchInterval : false)
  });

  useEffect(() => {
    setPreviewRecipient(undefined);
  }, [campaignId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const details = query.data;
  const tabs: DrawerTab[] = ["overview", "message", "recipients", "logs"];

  return (
    <div className="cmp-drawer-layer">
      <button type="button" className="cmp-drawer-backdrop" aria-label={d("close")} onClick={onClose} />
      <aside className="cmp-drawer" role="dialog" aria-modal="true" aria-label={d("title")} tabIndex={-1} ref={panelRef}>
        <header className="cmp-drawer-header">
          <div className="cmp-drawer-title">
            <span className="cmp-name-icon is-large"><CIcon name="megaphone" size={18} /></span>
            <div>
              <h3 title={details?.name}>{details?.name ?? d("title")}</h3>
              {details && (
                <div className="cmp-drawer-sub">
                  <StatusBadge status={details.status} />
                  <code dir="ltr">{shortId(details.id)}</code>
                  {details.archived_at && <span className="cmp-mini-tag is-gray">{t("campaignsUi.table.archived")}</span>}
                </div>
              )}
            </div>
          </div>
          <div className="cmp-drawer-head-actions">
            {details && <CampaignActionsMenu row={details} perms={perms} onAction={onAction} />}
            <button type="button" className="cmp-icon-btn" onClick={onClose} aria-label={d("close")}>
              <CIcon name="x" size={18} />
            </button>
          </div>
        </header>
        <nav className="cmp-drawer-tabs" role="tablist">
          {tabs.map((item) => (
            <button key={item} type="button" role="tab" aria-selected={tab === item} className={tab === item ? "is-active" : ""} onClick={() => onTabChange(item)}>
              {t(`campaignsUi.drawer.tabs.${item}`)}
            </button>
          ))}
        </nav>
        <div className="cmp-drawer-body">
          {query.isLoading && (
            <div className="cmp-drawer-skeleton">
              {Array.from({ length: 6 }).map((_, index) => <span key={index} className="cmp-skel cmp-skel-line" />)}
            </div>
          )}
          {query.isError && (
            <div className="cmp-inline-error">
              {d("loadError")}
              <button type="button" className="cmp-link-button" onClick={() => query.refetch()}>{t("campaignsUi.table.retry")}</button>
            </div>
          )}
          {details && tab === "overview" && <OverviewTab details={details} timeZone={timeZone} onTab={onTabChange} perms={perms} onAction={onAction} />}
          {details && tab === "message" && (
            <MessageTab
              campaignId={details.id}
              recipientId={previewRecipient}
              onClearRecipient={() => setPreviewRecipient(undefined)}
              onPick={() => onTabChange("recipients")}
              timeZone={timeZone}
            />
          )}
          {details && tab === "recipients" && (
            <RecipientsTab
              campaignId={details.id}
              timeZone={timeZone}
              onPreview={(recipientId) => {
                setPreviewRecipient(recipientId);
                onTabChange("message");
              }}
            />
          )}
          {details && tab === "logs" && <LogsTab campaignId={details.id} timeZone={timeZone} />}
        </div>
        <footer className="cmp-drawer-footer">
          {perms.canCreate && (
            <button type="button" className="cmp-btn cmp-btn-ghost" disabled={!details} onClick={() => details && onDuplicate(details)}>
              <CIcon name="copy" size={16} />
              {d("footerDuplicate")}
            </button>
          )}
          <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => onOpenReport(campaignId)}>
            <CIcon name="report" size={16} />
            {d("footerReport")}
          </button>
        </footer>
      </aside>
    </div>
  );
}
