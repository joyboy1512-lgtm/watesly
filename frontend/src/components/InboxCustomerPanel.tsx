import { FormEvent, RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { uploadFile } from "../lib/uploads";
import { formatWaitingMinutes } from "../lib/inboxHelpers";
import { buildWaMeLink, formatWindowExpiry } from "../lib/serviceWindow";
import { formatAppTime } from "../lib/language";
import { toastStore } from "../stores/toast";
import type { Conversation, Message } from "../types/api";
import type { Note, Tag } from "../types/inbox";
import InboxCustomFieldsPanel from "./InboxCustomFieldsPanel";
import InboxMergeSuggestions from "./InboxMergeSuggestions";
import InboxTimeline from "./InboxTimeline";
import { WhatsAppBrandMark } from "./Icon";

export type CustomerPanelTab = "summary" | "ops" | "knowledge" | "history" | "media" | "crm";

type EmployeeOption = { membership_id: string; full_name: string; role: string };

type ContactDetail = {
  id: string;
  lifecycle_stage?: string;
  avatar_url?: string | null;
  email?: string | null;
  region?: string | null;
  display_name?: string | null;
};

type CsatData = {
  score: number | null;
  comment: string | null;
  source: string | null;
  updated_at: string | null;
};

type KnowledgeArticle = { id: string; title: string; body: string };

type Attribution = {
  source_campaign_name?: string | null;
  source_tracked_link_name?: string | null;
};

type Props = {
  panelRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  conversation: Conversation | null;
  conversationId: string | null;
  isArchived: boolean;
  windowClosed: boolean;
  channelType: string;
  channelLabel: string;
  statusLabels: Record<string, string>;
  priorityLabels: Record<string, string>;
  contactDetail: ContactDetail | null;
  contactLoading: boolean;
  employees: EmployeeOption[];
  canViewUsers: boolean;
  tags: Tag[];
  allTags: Tag[];
  notes: Note[];
  noteText: string;
  onNoteTextChange: (value: string) => void;
  onSaveNote: () => void;
  csat: CsatData | null | undefined;
  csatScore: string;
  onCsatScoreChange: (value: string) => void;
  onSubmitCsat: () => void;
  attachments: Message[];
  knowledgeArticles: KnowledgeArticle[];
  attribution: Attribution | null | undefined;
  checked: boolean;
  bulkBusy: boolean;
  onToggleChecked: () => void;
  onArchive: () => void;
  onUpdateConversation: (payload: Record<string, unknown>) => Promise<void>;
  onAddTag: (tagId: string) => void;
  onRemoveTag: (tagId: string) => void;
  onApplyReplyTemplate: (body: string, meta?: { articleId?: string }) => void;
  onGenerateFaq: () => void;
  onCreateDeal: () => void;
  onCopyPhone: () => void;
};

const LIFECYCLE_STEPS: Array<{ value: string; label: string }> = [
  { value: "lead", label: "استفسار" },
  { value: "qualified", label: "بيانات" },
  { value: "proposal", label: "عرض" },
  { value: "won", label: "حجز" },
  { value: "customer", label: "عميل" }
];

const LIFECYCLE_ALT: Array<{ value: string; label: string }> = [
  { value: "lost", label: "خسارة" },
  { value: "churned", label: "متوقف" }
];

const TABS: Array<{ id: CustomerPanelTab; label: string }> = [
  { id: "summary", label: "الملخص" },
  { id: "ops", label: "التشغيل" },
  { id: "knowledge", label: "المعرفة" },
  { id: "history", label: "السجل" },
  { id: "media", label: "الوسائط" },
  { id: "crm", label: "CRM" }
];

const TAB_STORAGE_KEY = "watesly.inbox.customerPanelTab";

function initials(name: string | null | undefined, address: string | null | undefined): string {
  return (name || address || "?").slice(0, 2).toUpperCase();
}

export default function InboxCustomerPanel({
  panelRef,
  onClose,
  conversation,
  conversationId,
  isArchived,
  windowClosed,
  channelType,
  channelLabel,
  statusLabels,
  priorityLabels,
  contactDetail,
  contactLoading,
  employees,
  canViewUsers,
  tags,
  allTags,
  notes,
  noteText,
  onNoteTextChange,
  onSaveNote,
  csat,
  csatScore,
  onCsatScoreChange,
  onSubmitCsat,
  attachments,
  knowledgeArticles,
  attribution,
  checked,
  bulkBusy,
  onToggleChecked,
  onArchive,
  onUpdateConversation,
  onAddTag,
  onRemoveTag,
  onApplyReplyTemplate,
  onGenerateFaq,
  onCreateDeal,
  onCopyPhone
}: Props) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<CustomerPanelTab>(() => {
    const saved = sessionStorage.getItem(TAB_STORAGE_KEY) as CustomerPanelTab | null;
    return TABS.some((item) => item.id === saved) ? saved! : "summary";
  });
  const [quickNote, setQuickNote] = useState("");
  const [savingQuickNote, setSavingQuickNote] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  useEffect(() => {
    sessionStorage.setItem(TAB_STORAGE_KEY, tab);
  }, [tab]);

  useEffect(() => {
    setQuickNote("");
  }, [conversationId]);

  const lifecycle = contactDetail?.lifecycle_stage ?? "lead";
  const avatarUrl = contactDetail?.avatar_url || null;
  const phone = conversation?.contact_address ?? "";
  const waLink = phone ? buildWaMeLink(phone) : null;
  const name = conversation?.contact_name || contactDetail?.display_name || "عميل";
  const waitingLabel =
    conversation?.needs_reply && conversation.waiting_minutes != null
      ? formatWaitingMinutes(conversation.waiting_minutes)
      : null;
  const lastTouch = conversation?.last_message_at
    ? formatAppTime(conversation.last_message_at)
    : "—";
  const windowLabel = conversation?.service_window_open
    ? `نشطة (${formatWindowExpiry(conversation.service_window_expires_at)})`
    : windowClosed
      ? "مغلقة — يلزم قالب"
      : "غير نشطة";
  const stepIndex = LIFECYCLE_STEPS.findIndex((item) => item.value === lifecycle);
  const isAltLifecycle = LIFECYCLE_ALT.some((item) => item.value === lifecycle);
  const knowledgeCount = knowledgeArticles.length;
  const hasAttribution = Boolean(
    attribution?.source_campaign_name || attribution?.source_tracked_link_name
  );
  const internalNotes = useMemo(
    () => notes.filter((note) => (note.kind ?? "note") !== "whisper"),
    [notes]
  );

  async function saveLifecycle(stage: string) {
    const contactId = conversation?.contact_id;
    if (!contactId || isArchived) return;
    try {
      await api.patch(`/contacts/${contactId}`, { lifecycle_stage: stage });
      await queryClient.invalidateQueries({ queryKey: ["inbox-contact", contactId] });
      toastStore.getState().show("تم تحديث مرحلة العميل.", "success");
    } catch {
      toastStore.getState().show("تعذر تحديث المرحلة.", "error");
    }
  }

  async function saveQuickNote(event: FormEvent) {
    event.preventDefault();
    if (!conversationId || !quickNote.trim()) return;
    setSavingQuickNote(true);
    try {
      await api.post(`/inbox-tools/conversations/${conversationId}/notes`, {
        body: quickNote.trim()
      });
      setQuickNote("");
      await queryClient.invalidateQueries({ queryKey: ["conversation-notes", conversationId] });
      await queryClient.invalidateQueries({ queryKey: ["conversation-timeline", conversationId] });
      toastStore.getState().show("تم حفظ الملاحظة.", "success");
      if (tab !== "history") setTab("history");
    } catch {
      toastStore.getState().show("تعذر حفظ الملاحظة.", "error");
    } finally {
      setSavingQuickNote(false);
    }
  }

  async function onAvatarSelected(file: File | null) {
    const contactId = conversation?.contact_id;
    if (!file || !contactId || isArchived) return;
    if (!file.type.startsWith("image/")) {
      toastStore.getState().show("اختر صورة فقط.", "error");
      return;
    }
    setUploadingAvatar(true);
    try {
      const uploaded = await uploadFile(file);
      await api.patch(`/contacts/${contactId}`, { avatar_url: uploaded.public_url });
      await queryClient.invalidateQueries({ queryKey: ["inbox-contact", contactId] });
      toastStore.getState().show("تم تحديث صورة العميل.", "success");
    } catch {
      toastStore.getState().show("تعذر رفع صورة العميل.", "error");
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function clearAvatar() {
    const contactId = conversation?.contact_id;
    if (!contactId || isArchived) return;
    try {
      await api.patch(`/contacts/${contactId}`, { avatar_url: "" });
      await queryClient.invalidateQueries({ queryKey: ["inbox-contact", contactId] });
      toastStore.getState().show("تم حذف صورة العميل.", "success");
    } catch {
      toastStore.getState().show("تعذر حذف الصورة.", "error");
    }
  }

  return (
    <aside className="customer-panel customer-panel-v2" ref={panelRef}>
      <button className="panel-close" onClick={onClose} type="button" aria-label="إغلاق التفاصيل">
        ×
      </button>

      <div className="customer-profile customer-profile-v2">
        <div className="customer-avatar-wrap">
          {avatarUrl ? (
            <img className="avatar avatar-large customer-avatar-image" src={avatarUrl} alt={name} />
          ) : (
            <div className="avatar avatar-large">{initials(conversation?.contact_name, conversation?.contact_address)}</div>
          )}
          <div className="customer-avatar-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => void onAvatarSelected(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              className="secondary-button compact"
              disabled={!conversation?.contact_id || isArchived || uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadingAvatar ? "جاري الرفع…" : avatarUrl ? "تغيير الصورة" : "رفع صورة"}
            </button>
            {avatarUrl && (
              <button type="button" className="secondary-button compact" disabled={isArchived} onClick={() => void clearAvatar()}>
                حذف
              </button>
            )}
          </div>
        </div>
        <h3>{name}</h3>
        <button type="button" className="customer-phone-chip" dir="ltr" onClick={onCopyPhone} title="نسخ الرقم">
          {phone || "—"}
        </button>
        <div className="customer-meta-badges">
          <span className="customer-meta-badge">
            {channelType === "whatsapp" ? <WhatsAppBrandMark size={14} /> : null}
            {channelLabel}
          </span>
          <span className="customer-meta-badge">{windowLabel}</span>
          {conversation?.priority && (
            <span className={`customer-meta-badge priority-badge priority-${conversation.priority}`}>
              {priorityLabels[conversation.priority]}
            </span>
          )}
        </div>
        <div className="customer-link-row customer-link-row-primary">
          {conversation && (
            <>
              <Link
                to={`/contacts?q=${encodeURIComponent(conversation.contact_address)}`}
                className="secondary-button"
              >
                ملف العميل
              </Link>
              {waLink && channelType === "whatsapp" && (
                <a className="secondary-button" href={waLink} target="_blank" rel="noreferrer">
                  واتساب
                </a>
              )}
              <Link to="/crm" className="secondary-button">
                CRM
              </Link>
              <button type="button" className="secondary-button" onClick={onCreateDeal} disabled={!conversationId || isArchived}>
                صفقة
              </button>
            </>
          )}
        </div>
      </div>

      <div className="customer-panel-tabs" role="tablist" aria-label="أقسام ملف العميل">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            {item.id === "knowledge" && knowledgeCount > 0 ? ` (${knowledgeCount})` : ""}
            {item.id === "media" && attachments.length > 0 ? ` (${attachments.length})` : ""}
          </button>
        ))}
      </div>

      <div className="customer-panel-body">
        {tab === "summary" && (
          <>
            <div className="customer-section customer-stat-grid">
              <div>
                <span>آخر تواصل</span>
                <strong>{lastTouch}</strong>
              </div>
              <div>
                <span>الانتظار</span>
                <strong>{waitingLabel || "—"}</strong>
              </div>
              <div>
                <span>غير مقروء</span>
                <strong>{(conversation?.unread_count ?? 0).toLocaleString("ar")}</strong>
              </div>
              <div>
                <span>CSAT</span>
                <strong>{csat?.score != null ? `${csat.score}/5` : "—"}</strong>
              </div>
            </div>

            <div className="customer-section">
              <h4>حالة سريعة</h4>
              <div className="detail-row">
                <span>الحالة</span>
                <strong>{statusLabels[conversation?.status ?? ""] ?? "—"}</strong>
              </div>
              <div className="detail-row">
                <span>المعيّن</span>
                <strong>
                  {employees.find((item) => item.membership_id === conversation?.assigned_membership_id)?.full_name ||
                    "غير معيّنة"}
                </strong>
              </div>
              <div className="detail-row">
                <span>المرحلة</span>
                <strong>
                  {LIFECYCLE_STEPS.find((item) => item.value === lifecycle)?.label ||
                    LIFECYCLE_ALT.find((item) => item.value === lifecycle)?.label ||
                    lifecycle}
                </strong>
              </div>
              {contactDetail?.region && (
                <div className="detail-row">
                  <span>المنطقة</span>
                  <strong>{contactDetail.region}</strong>
                </div>
              )}
            </div>

            {hasAttribution && (
              <div className="customer-section">
                <h4>مصدر العميل</h4>
                {attribution?.source_campaign_name && (
                  <p className="inbox-attribution-row">
                    <span>حملة</span>
                    <Link to="/campaigns">{attribution.source_campaign_name}</Link>
                  </p>
                )}
                {attribution?.source_tracked_link_name && (
                  <p className="inbox-attribution-row">
                    <span>رابط تتبع</span>
                    <strong>{attribution.source_tracked_link_name}</strong>
                  </p>
                )}
              </div>
            )}

            <div className="customer-section">
              <h4>الوسوم</h4>
              <div className="tag-list">
                {tags.map((tag) => (
                  <button key={tag.id} type="button" onClick={() => onRemoveTag(tag.id)}>
                    {tag.name} ×
                  </button>
                ))}
              </div>
              <select
                className="tag-select"
                defaultValue=""
                disabled={isArchived}
                onChange={(e) => {
                  if (e.target.value) onAddTag(e.target.value);
                  e.currentTarget.value = "";
                }}
              >
                <option value="">إضافة وسم</option>
                {allTags
                  .filter((tag) => !tags.some((item) => item.id === tag.id))
                  .map((tag) => (
                    <option key={tag.id} value={tag.id}>
                      {tag.name}
                    </option>
                  ))}
              </select>
            </div>

            <form className="customer-section customer-quick-note" onSubmit={(e) => void saveQuickNote(e)}>
              <h4>ملاحظة سريعة</h4>
              <input
                value={quickNote}
                onChange={(e) => setQuickNote(e.target.value)}
                placeholder="اكتب ملاحظة للفريق…"
                disabled={isArchived || !conversationId}
              />
              <button type="submit" className="secondary-action" disabled={isArchived || !quickNote.trim() || savingQuickNote}>
                {savingQuickNote ? "جاري الحفظ…" : "حفظ"}
              </button>
            </form>
          </>
        )}

        {tab === "ops" && (
          <>
            <div className="customer-section">
              <h4>إدارة المحادثة</h4>
              {canViewUsers && (
                <label className="control-label">
                  <span>الموظف المسؤول</span>
                  <select
                    value={conversation?.assigned_membership_id ?? ""}
                    disabled={isArchived}
                    onChange={(e) => void onUpdateConversation({ assigned_membership_id: e.target.value || null })}
                  >
                    <option value="">غير معيّنة</option>
                    {employees.map((item) => (
                      <option key={item.membership_id} value={item.membership_id}>
                        {item.full_name} · {item.role}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="control-label">
                <span>الحالة</span>
                <select
                  value={conversation?.status ?? "open"}
                  disabled={isArchived}
                  onChange={(e) => void onUpdateConversation({ status: e.target.value })}
                >
                  <option value="open">مفتوحة</option>
                  <option value="pending">قيد الانتظار</option>
                  <option value="closed">مغلقة</option>
                  <option value="spam">مزعجة</option>
                </select>
              </label>
              <label className="control-label">
                <span>الأولوية</span>
                <select
                  value={conversation?.priority ?? "normal"}
                  disabled={isArchived}
                  onChange={(e) => void onUpdateConversation({ priority: e.target.value })}
                >
                  <option value="low">منخفضة</option>
                  <option value="normal">عادية</option>
                  <option value="high">مرتفعة</option>
                  <option value="urgent">عاجلة</option>
                </select>
              </label>
            </div>

            <div className="customer-section">
              <h4>مرحلة العميل</h4>
              <div className="lifecycle-stepper" role="list">
                {LIFECYCLE_STEPS.map((item, index) => {
                  const active = item.value === lifecycle;
                  const done = stepIndex >= 0 && index <= stepIndex && !isAltLifecycle;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="listitem"
                      className={`lifecycle-step${active ? " is-active" : ""}${done ? " is-done" : ""}`}
                      disabled={!conversation?.contact_id || isArchived || contactLoading}
                      onClick={() => void saveLifecycle(item.value)}
                    >
                      <i>{index + 1}</i>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="lifecycle-alt-row">
                {LIFECYCLE_ALT.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`secondary-button compact${lifecycle === item.value ? " is-active" : ""}`}
                    disabled={!conversation?.contact_id || isArchived || contactLoading}
                    onClick={() => void saveLifecycle(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="customer-section customer-danger-zone">
              <h4>إجراءات المحادثة</h4>
              <div className="customer-select-actions">
                <button type="button" className="secondary-button" onClick={onToggleChecked} disabled={!conversation}>
                  {checked ? "إلغاء التحديد" : "تحديد المحادثة"}
                </button>
                <button
                  type="button"
                  className="secondary-button customer-archive-btn"
                  disabled={!conversation || isArchived || bulkBusy}
                  onClick={onArchive}
                >
                  أرشفة / حذف
                </button>
              </div>
            </div>
          </>
        )}

        {tab === "knowledge" && (
          <div className="customer-section">
            <h4>قاعدة المعرفة</h4>
            {knowledgeArticles.length === 0 ? (
              <p className="hint-text">لا مقالات مرتبطة بآخر رسالة حالياً.</p>
            ) : (
              <>
                <p className="hint-text">مقالات ذات صلة بآخر رسالة العميل</p>
                <div className="inbox-kb-list">
                  {knowledgeArticles.map((article) => (
                    <article key={article.id} className="inbox-kb-card">
                      <strong>{article.title}</strong>
                      <p>{article.body}</p>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => onApplyReplyTemplate(article.body, { articleId: article.id })}
                        disabled={isArchived}
                      >
                        استخدام كرد
                      </button>
                    </article>
                  ))}
                </div>
              </>
            )}
            <button
              type="button"
              className="secondary-button"
              onClick={onGenerateFaq}
              disabled={isArchived || !conversationId}
            >
              توليد FAQ من المحادثة
            </button>
          </div>
        )}

        {tab === "history" && (
          <>
            <InboxTimeline conversationId={conversationId} />
            <div className="customer-section">
              <h4>تقييم CSAT</h4>
              {csat?.score != null ? (
                <p className="hint-text">
                  آخر تقييم: <strong>{csat.score}/5</strong>
                  {csat.comment ? ` — ${csat.comment}` : ""}
                  {csat.source ? ` · المصدر: ${csat.source}` : ""}
                </p>
              ) : (
                <p className="hint-text">لا تقييم محفوظ بعد. بعد إغلاق المحادثة — أو يُرسل العميل: تقييم:5</p>
              )}
              <div className="inline-actions">
                <select value={csatScore} onChange={(e) => onCsatScoreChange(e.target.value)}>
                  <option value="">—</option>
                  <option value="5">5 ممتاز</option>
                  <option value="4">4 جيد</option>
                  <option value="3">3 متوسط</option>
                  <option value="2">2 ضعيف</option>
                  <option value="1">1 سيء</option>
                </select>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={onSubmitCsat}
                  disabled={!csatScore || !conversationId}
                >
                  حفظ
                </button>
              </div>
            </div>
            <div className="customer-section">
              <h4>ملاحظات داخلية</h4>
              <div className="notes-list">
                {internalNotes.map((note) => (
                  <article key={note.id}>
                    <p>{note.body}</p>
                    <small>{new Date(note.created_at).toLocaleString("ar")}</small>
                  </article>
                ))}
              </div>
              <textarea
                placeholder="أضف ملاحظة للفريق…"
                value={noteText}
                onChange={(e) => onNoteTextChange(e.target.value)}
                disabled={isArchived}
              />
              <button className="secondary-action" onClick={onSaveNote} disabled={!noteText.trim() || isArchived}>
                حفظ الملاحظة
              </button>
            </div>
          </>
        )}

        {tab === "media" && (
          <div className="customer-section">
            <h4>المرفقات</h4>
            {attachments.length === 0 ? (
              <p className="hint-text">لا مرفقات في هذه المحادثة بعد.</p>
            ) : (
              <div className="inbox-attachments-strip" role="list" aria-label="مرفقات المحادثة">
                {attachments.map((item) => {
                  const label =
                    item.type === "image"
                      ? "صورة"
                      : item.type === "video"
                        ? "فيديو"
                        : item.type === "audio"
                          ? "صوت"
                          : "ملف";
                  const title = item.media_filename || item.media_caption || item.text_body || label;
                  return (
                    <a
                      key={item.id}
                      className={`inbox-attachment-tile is-${item.type}`}
                      href={item.media_url ?? "#"}
                      target="_blank"
                      rel="noreferrer"
                      role="listitem"
                      title={`${label} · ${item.direction === "inbound" ? "وارد" : "صادر"}`}
                    >
                      {item.type === "image" && item.media_url ? (
                        <img src={item.media_url} alt={title} loading="lazy" />
                      ) : item.type === "video" && item.media_url ? (
                        <video src={item.media_url} muted preload="metadata" playsInline />
                      ) : (
                        <span className="inbox-attachment-fallback">
                          {item.type === "audio" ? "♪" : "📄"}
                          <small>{title}</small>
                        </span>
                      )}
                      <span className="inbox-attachment-meta">
                        {label}
                        <small>{item.direction === "inbound" ? "وارد" : "صادر"}</small>
                      </span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === "crm" && (
          <>
            <div className="customer-section">
              <h4>روابط CRM</h4>
              <div className="customer-link-row">
                {conversation && (
                  <>
                    <Link
                      to={`/contacts?q=${encodeURIComponent(conversation.contact_address)}`}
                      className="secondary-button"
                    >
                      فتح جهة الاتصال
                    </Link>
                    <Link to="/crm" className="secondary-button">
                      لوحة CRM
                    </Link>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={onCreateDeal}
                      disabled={!conversationId || isArchived}
                    >
                      إنشاء صفقة
                    </button>
                  </>
                )}
              </div>
              {contactDetail?.email && (
                <p className="hint-text" style={{ marginTop: 10 }}>
                  البريد: <span dir="ltr">{contactDetail.email}</span>
                </p>
              )}
            </div>
            <InboxCustomFieldsPanel contactId={conversation?.contact_id ?? null} disabled={isArchived} />
            <InboxMergeSuggestions contactId={conversation?.contact_id ?? null} disabled={isArchived} />
          </>
        )}
      </div>
    </aside>
  );
}
