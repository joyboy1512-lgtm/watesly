import { FormEvent, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, formatApiError } from "../lib/api";
import { hasNavPermission } from "../lib/navPermissions";
import { toastStore } from "../stores/toast";
import { WhatsAppBrandMark } from "../components/Icon";
import "../components/campaigns/campaigns.css";
import {
  CHANNEL_TYPE_OPTIONS,
  type BasicChannel,
  type ChannelRow,
  type ChannelUsageBoard,
  channelSetupState,
  channelStatusClass,
  channelTypeClass,
  channelTypeHint,
  channelsForBranch,
  formatChannelStatus,
  formatChannelType,
  formatMacBalance,
  formatMacCycleMonth,
  macBalanceClass,
  mergeChannelRows
} from "../lib/channelHelpers";
import { formatWhatsAppStatus, whatsappStatusBadgeClass } from "../lib/teamHelpers";

type Organization = { id: string; name: string };
type CatalogStep = "list" | "catalog" | "form";

const CATALOG = [
  { type: "whatsapp", group: "business", badge: "popular", title: "واتساب للأعمال", detail: "اربط رقم واتساب عبر منصة الأعمال لخدمة عملائك من واتسلي.", action: "ربط" },
  { type: "tiktok", group: "business", badge: "beta", title: "تيك توك", detail: "اربط رسائل تيك توك للأعمال ليتواصل عملاؤك معك من الوارد.", action: "ربط" },
  { type: "messenger", group: "business", badge: "popular", title: "ماسنجر", detail: "اربط صفحة فيسبوك لإدارة رسائلها من صندوق وارد واتسلي.", action: "ربط" },
  { type: "instagram", group: "business", badge: "", title: "إنستغرام", detail: "اربط حساب النشاط التجاري لاستقبال الرسائل الخاصة والرد عليها من الوارد.", action: "ربط" },
  { type: "telegram", group: "business", badge: "", title: "تيليجرام", detail: "اربط بوت تيليجرام ليصل الدعم الفوري إلى صندوق الوارد.", action: "ربط" },
  { type: "viber", group: "business", badge: "", title: "فايبر", detail: "اربط بوت فايبر لتمكين دعم العملاء والرد عليهم من واتسلي.", action: "ربط" },
  { type: "line", group: "business", badge: "", title: "LINE", detail: "اربط حساب LINE الرسمي للرد على عملائك في الوقت المناسب.", action: "ربط" },
  { type: "wechat", group: "business", badge: "", title: "وي تشات", detail: "اربط حساب خدمة وي تشات لاستقبال رسائل العملاء والرد عليها.", action: "ربط" },
  { type: "web_chat", group: "live", badge: "", title: "دردشة الموقع", detail: "أضف نافذة محادثة إلى موقعك ليستطيع الزائر مراسلتك مباشرة.", action: "ربط" }
] as const;

const MESSAGING_TYPES = new Set(["telegram", "tiktok", "viber", "line", "wechat"]);

const CATALOG_FILTERS = [
  { id: "all", label: "الكل" },
  { id: "business", label: "رسائل الأعمال" },
  { id: "calls", label: "المكالمات" },
  { id: "sms", label: "الرسائل القصيرة" },
  { id: "email", label: "البريد" },
  { id: "live", label: "الدردشة المباشرة" }
] as const;

function CatalogMark({ type }: { type: (typeof CATALOG)[number]["type"] }) {
  if (type === "whatsapp") return <WhatsAppBrandMark size={36} title="واتساب" />;
  if (type === "tiktok") {
    return (
      <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#111" />
        <path fill="#25f4ee" d="M14 6.2c.6 1.3 1.6 2.2 3 2.6v2.1a5.4 5.4 0 0 1-3-1.1v4.7a4.5 4.5 0 1 1-4.5-4.5c.2 0 .5 0 .7.1v2.2a2.3 2.3 0 1 0 1.6 2.2V6.2H14Z" />
        <path fill="#fe2c55" d="M14.4 6.5c.6 1.2 1.5 2.1 2.8 2.5v1.7a5 5 0 0 1-2.6-.9v4.6a4.2 4.2 0 1 1-4.2-4.2c.2 0 .4 0 .6.1v1.9a2.1 2.1 0 1 0 1.5 2V6.5h1.9Z" />
      </svg>
    );
  }
  if (type === "telegram") {
    return (
      <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#2aa1d8" />
        <path fill="#fff" d="M6.2 11.7 16.8 7.6c.5-.2.9.1.8.7l-1.8 8.4c-.1.5-.5.6-.9.4l-2.6-1.9-1.3 1.2c-.1.1-.3.2-.5.2l.2-2.6 4.7-4.3-5.8 3.6-2.2-.7c-.5-.1-.5-.5.2-.7Z" />
      </svg>
    );
  }
  if (type === "viber") {
    return (
      <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#7360f2" />
        <path fill="#fff" d="M8.2 7.2h2.2l.7 2.2-1.3 1.1a7.2 7.2 0 0 0 3.7 3.7l1.1-1.3 2.2.7v2.2c0 .6-.5 1.1-1.2 1A8.6 8.6 0 0 1 7.2 8.4c-.1-.7.4-1.2 1-1.2Z" />
      </svg>
    );
  }
  if (type === "line") {
    return (
      <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#06c755" />
        <path fill="#fff" d="M7.2 8.2h9.6v5.4c0 .7-.6 1.3-1.3 1.3H11l-2.1 1.6v-1.6H8.5c-.7 0-1.3-.6-1.3-1.3V8.2Z" />
      </svg>
    );
  }
  if (type === "wechat") {
    return (
      <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#2dc100" />
        <circle cx="9" cy="11" r="3.2" fill="#fff" />
        <circle cx="14.2" cy="13.2" r="2.6" fill="#e9ffe4" />
      </svg>
    );
  }
  if (type === "instagram") {
    return (
      <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <linearGradient id="ch-ig" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#f9ce34" />
            <stop offset="0.5" stopColor="#ee2a7b" />
            <stop offset="1" stopColor="#6228d7" />
          </linearGradient>
        </defs>
        <rect width="24" height="24" rx="6" fill="url(#ch-ig)" />
        <circle cx="12" cy="12" r="4.2" fill="none" stroke="#fff" strokeWidth="1.6" />
        <circle cx="17.2" cy="6.8" r="1" fill="#fff" />
      </svg>
    );
  }
  if (type === "messenger") {
    return (
      <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#0084ff" />
        <path fill="#fff" d="M12 6.4c-3.3 0-6 2.35-6 5.25 0 1.65.8 3.12 2.06 4.1v2.15l1.9-.1c.64.18 1.32.28 2.04.28 3.3 0 6-2.35 6-5.25S15.3 6.4 12 6.4Z" />
      </svg>
    );
  }
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="8" fill="#128c7e" />
      <path fill="#fff" d="M6 7.2h12v7.2H10.2L7 17v-2.6H6V7.2Z" />
    </svg>
  );
}

function resumeConnect(channel: ChannelRow): { href: string } | { run: "widget" | "messaging" } | null {
  if (channel.channel_type === "whatsapp" && !channel.whatsapp_phone) {
    return { href: `/whatsapp-connect?channel=${channel.channel_id}` };
  }
  if ((channel.channel_type === "instagram" || channel.channel_type === "messenger") && channel.channel_status === "pending") {
    const path = channel.channel_type === "instagram" ? "instagram-connect" : "messenger-connect";
    return { href: `/${path}?channel=${channel.channel_id}` };
  }
  if (channel.channel_type === "web_chat" && channel.channel_status === "pending") return { run: "widget" };
  if (MESSAGING_TYPES.has(channel.channel_type) && channel.channel_status !== "active") return { run: "messaging" };
  return null;
}

export default function ChannelsPage() {
  const client = useQueryClient();
  const [branchFilter, setBranchFilter] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [type, setType] = useState("whatsapp");
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [macFilter, setMacFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const [step, setStep] = useState<CatalogStep>("list");
  const [catalogFilter, setCatalogFilter] = useState<(typeof CATALOG_FILTERS)[number]["id"]>("all");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [createdId, setCreatedId] = useState("");
  const [savedToken, setSavedToken] = useState("");
  const [saved, setSaved] = useState(false);
  const [wabaId, setWabaId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [displayPhone, setDisplayPhone] = useState("");
  const [verifiedName, setVerifiedName] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [pageId, setPageId] = useState("");
  const [igUserId, setIgUserId] = useState("");
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [readinessDetail, setReadinessDetail] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [verifyToken, setVerifyToken] = useState("");

  const profile = useQuery({
    queryKey: ["current-user"],
    queryFn: async () => (await api.get<{ permissions?: string[] }>("/auth/me")).data
  });
  const organizations = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => (await api.get<Organization[]>("/organizations")).data
  });
  const channelsQuery = useQuery({
    queryKey: ["channels"],
    queryFn: async () => (await api.get<BasicChannel[]>("/channels")).data
  });
  const usageBoard = useQuery({
    queryKey: ["channels-usage-board"],
    queryFn: async () => (await api.get<ChannelUsageBoard>("/channels/usage-board")).data,
    retry: 1
  });

  const canManage = hasNavPermission(profile.data?.permissions, "channels.manage");
  const canManageBilling = hasNavPermission(profile.data?.permissions, "billing.manage");

  const orgMap = useMemo(
    () => new Map((organizations.data ?? []).map((item) => [item.id, item.name])),
    [organizations.data]
  );

  const allRows = useMemo(
    () => mergeChannelRows(channelsQuery.data ?? [], usageBoard.data),
    [channelsQuery.data, usageBoard.data]
  );

  const visibleRows = useMemo(
    () => channelsForBranch(allRows, branchFilter),
    [allRows, branchFilter]
  );

  const board = usageBoard.data;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return visibleRows.filter((item) => {
      if (typeFilter && item.channel_type !== typeFilter) return false;
      if (statusFilter && item.channel_status !== statusFilter) return false;
      if (macFilter === "active" && item.mac_count <= 0) return false;
      if (macFilter === "idle" && item.mac_count > 0) return false;
      if (macFilter === "over" && !board?.is_over_mac) return false;
      if (!term) return true;
      const haystack = `${item.channel_name} ${item.channel_type} ${item.external_id ?? ""} ${orgMap.get(item.organization_id) ?? ""} ${item.whatsapp_phone ?? ""}`.toLowerCase();
      return haystack.includes(term);
    });
  }, [visibleRows, search, typeFilter, statusFilter, macFilter, orgMap, board?.is_over_mac]);

  const stats = useMemo(() => {
    return {
      total: visibleRows.length,
      whatsapp: visibleRows.filter((item) => item.channel_type === "whatsapp").length,
      active: visibleRows.filter((item) => item.channel_status === "active").length,
      connected: visibleRows.filter((item) => item.whatsapp_status === "active").length
    };
  }, [visibleRows]);

  const setup = channelSetupState(visibleRows);
  const isLoading = channelsQuery.isLoading || (usageBoard.isLoading && !channelsQuery.data);
  const loadError = channelsQuery.isError && usageBoard.isError;
  const boardPartial = usageBoard.isError && (channelsQuery.data?.length ?? 0) > 0;

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!canManage) {
      toastStore.getState().show("ليس لديك صلاحية إضافة قنوات.", "error");
      return;
    }
    if (type === "whatsapp" && (!wabaId.trim() || !phoneNumberId.trim() || !displayPhone.trim() || !accessToken.trim())) {
      toastStore.getState().show("أكمل بيانات واتساب قبل الحفظ.", "error");
      return;
    }
    if ((type === "instagram" || type === "messenger") && (!pageId.trim() || !accessToken.trim())) {
      toastStore.getState().show("أكمل معرف الصفحة ورمز الوصول قبل الحفظ.", "error");
      return;
    }
    if ((type === "telegram" || type === "viber" || type === "tiktok") && !accessToken.trim()) {
      toastStore.getState().show("أدخل رمز الربط قبل الحفظ.", "error");
      return;
    }
    if (type === "line" && (!accessToken.trim() || !appSecret.trim())) {
      toastStore.getState().show("أدخل رمز قناة LINE وسر القناة.", "error");
      return;
    }
    if (type === "wechat" && (!appId.trim() || !appSecret.trim())) {
      toastStore.getState().show("أدخل معرف تطبيق وي تشات وسرّه.", "error");
      return;
    }
    setCreating(true);
    try {
      let channelId = createdId;
      let token = savedToken;
      if (!channelId) {
        const response = await api.post<BasicChannel>("/channels", {
          organization_id: organizationId,
          type,
          name: name.trim(),
          external_id: null
        });
        channelId = response.data.id;
        token = response.data.external_id ?? "";
        setCreatedId(channelId);
        setSavedToken(token);
      }
      if (type === "whatsapp") {
        await api.post("/whatsapp/accounts", {
          channel_id: channelId,
          waba_id: wabaId.trim(),
          phone_number_id: phoneNumberId.trim(),
          display_phone_number: displayPhone.trim(),
          verified_name: verifiedName.trim() || null,
          access_token: accessToken.trim()
        });
      } else if (type === "instagram") {
        await api.post("/instagram/accounts", {
          channel_id: channelId,
          page_id: pageId.trim(),
          access_token: accessToken.trim(),
          ig_user_id: igUserId.trim() || null
        });
      } else if (type === "messenger") {
        await api.post("/messenger/accounts", {
          channel_id: channelId,
          page_id: pageId.trim(),
          access_token: accessToken.trim()
        });
      } else if (MESSAGING_TYPES.has(type)) {
        const connected = await api.post<{ ready: boolean; readiness_detail: string | null; webhook_url: string; verify_token: string | null }>("/messaging/accounts", {
          channel_id: channelId,
          provider: type,
          access_token: accessToken.trim() || null,
          app_id: appId.trim() || null,
          app_secret: appSecret.trim() || null
        });
        setReadinessDetail(connected.data.readiness_detail ?? "");
        setWebhookUrl(connected.data.webhook_url);
        setVerifyToken(connected.data.verify_token ?? "");
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["channels"] }),
        client.invalidateQueries({ queryKey: ["channels-usage-board"] }),
        client.invalidateQueries({ queryKey: ["whatsapp-accounts"] }),
        client.invalidateQueries({ queryKey: ["instagram-accounts"] }),
        client.invalidateQueries({ queryKey: ["messenger-accounts"] })
      ]);
      setSaved(true);
      toastStore.getState().show("تم حفظ القناة.", "success");
    } catch (error) {
      const detail = formatApiError(error);
      const msg =
        detail.includes("CHANNEL_LIMIT") || detail.includes("Channel limit")
          ? "وصلت للحد الأقصى من القنوات في خطتك. ترقِّ خطتك لإضافة المزيد."
          : detail.includes("NO_ACTIVE_SUBSCRIPTION") || detail.includes("subscription")
            ? "يلزم اشتراك نشط لإضافة قناة."
            : detail.includes("INVALID_ORGANIZATION") || detail.includes("Organization")
              ? "الفرع المحدد غير صالح."
              : detail.includes("MISSING_PERMISSION")
                ? "ليس لديك صلاحية إضافة قنوات."
                : detail;
      toastStore.getState().show(msg, "error");
    } finally {
      setCreating(false);
    }
  }

  async function archiveChannel(channel: ChannelRow) {
    if (!canManage) {
      toastStore.getState().show("ليس لديك صلاحية أرشفة القنوات.", "error");
      return;
    }
    const confirmed = window.confirm(
      `أرشفة القناة "${channel.channel_name}"؟\nستختفي من القائمة ويُفصل ربط WhatsApp إن وُجد. المحادثات والسجلات تبقى محفوظة.`
    );
    if (!confirmed) return;
    try {
      await api.post(`/channels/${channel.channel_id}/archive`);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["channels"] }),
        client.invalidateQueries({ queryKey: ["channels-usage-board"] }),
        client.invalidateQueries({ queryKey: ["whatsapp-accounts"] })
      ]);
      toastStore.getState().show("تمت أرشفة القناة.", "success");
    } catch (error) {
      toastStore.getState().show(formatApiError(error) || "تعذر أرشفة القناة.", "error");
    }
  }

  function renderWhatsAppCell(channel: ChannelRow) {
    if (channel.channel_type !== "whatsapp") return <span className="admin-chip admin-chip-muted">—</span>;
    if (!channel.whatsapp_phone) return <span className="admin-chip admin-chip-muted">بانتظار الربط</span>;
    const label = channel.whatsapp_verified_name || channel.whatsapp_phone;
    return (
      <div className="channels-inline-cell">
        <strong dir="ltr">{label}</strong>
        {channel.whatsapp_status && (
          <span className={whatsappStatusBadgeClass(channel.whatsapp_status)}>
            {formatWhatsAppStatus(channel.whatsapp_status)}
          </span>
        )}
      </div>
    );
  }

  function renderMacCell(channel: ChannelRow) {
    if (!board) {
      return <span className="admin-chip admin-chip-muted">{channel.mac_count.toLocaleString("ar")} MAC</span>;
    }
    return (
      <div className="channels-inline-cell">
        <strong>{formatMacBalance(channel.mac_count, channel.included_mac)}</strong>
        <span className={macBalanceClass(channel.is_over_mac, channel.mac_count, channel.included_mac)}>
          {channel.is_over_mac ? `+${channel.over_mac_count.toLocaleString("ar")}` : "ضمن الحصة"}
        </span>
      </div>
    );
  }

  function openForm(nextType: string) {
    setType(nextType);
    setCreatedId("");
    setSavedToken("");
    setSaved(false);
    setWabaId("");
    setPhoneNumberId("");
    setDisplayPhone("");
    setVerifiedName("");
    setAccessToken("");
    setPageId("");
    setIgUserId("");
    setAppId("");
    setAppSecret("");
    setReadinessDetail("");
    setWebhookUrl("");
    setVerifyToken("");
    setName("");
    if (!organizationId && organizations.data?.length === 1) setOrganizationId(organizations.data[0].id);
    setStep("form");
  }

  function activateWidget(channelId: string) {
    void api
      .post<{ widget_token: string }>(`/web-chat/channels/${channelId}/activate`)
      .then((res) => {
        toastStore.getState().show(`رمز الودجت: ${res.data.widget_token}`, "success");
        return client.invalidateQueries({ queryKey: ["channels-usage-board"] });
      })
      .catch((error) => toastStore.getState().show(formatApiError(error), "error"));
  }

  function openExisting(channel: ChannelRow) {
    setType(channel.channel_type);
    setName(channel.channel_name);
    setOrganizationId(channel.organization_id);
    setCreatedId(channel.channel_id);
    setSaved(false);
    setSavedToken("");
    setAccessToken("");
    setAppId("");
    setAppSecret("");
    setReadinessDetail("");
    setWebhookUrl("");
    setVerifyToken("");
    setStep("form");
  }

  const catalogTitle = CATALOG.find((item) => item.type === type)?.title ?? "القناة";

  return (
    <main className="page">
      <div className="cmp-dashboard channels-page" dir="rtl">
      <header className="cmp-header">
        <div className="cmp-header-text">
          <h1>{step === "list" ? "قنواتي" : step === "catalog" ? "إضافة قناة" : catalogTitle}</h1>
          <p>
            {step === "list"
              ? "أرقامك وحساباتك المرتبطة وحالة كل واحد منها."
              : step === "catalog"
                ? "أي قناة تريد ربطها؟"
                : "أدخل تفاصيل القناة واحفظها في هذه المرحلة."}
          </p>
        </div>
        <div className="cmp-header-actions">
          {step !== "list" && (
            <button type="button" className="cmp-btn" onClick={() => setStep(step === "form" ? "catalog" : "list")}>
              رجوع
            </button>
          )}
          {step === "list" && canManage && (
            <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => setStep("catalog")}>
              إضافة قناة
            </button>
          )}
          <Link to="/assignments" className="cmp-btn">قواعد التوزيع</Link>
          <Link to="/billing" className="cmp-btn">الفوترة و MAC</Link>
        </div>
      </header>

      {step === "catalog" && canManage && (
        <section className="ch-catalog" aria-label="كتالوج القنوات">
          <div className="ch-catalog-bar">
            <div className="ch-catalog-tabs" role="tablist">
              {CATALOG_FILTERS.map((item) => (
                <button key={item.id} type="button" role="tab" aria-selected={catalogFilter === item.id} className={catalogFilter === item.id ? "is-active" : ""} onClick={() => setCatalogFilter(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
            <label className="ch-catalog-search">
              <input value={catalogQuery} onChange={(event) => setCatalogQuery(event.target.value)} placeholder="بحث في الكتالوج" aria-label="بحث في الكتالوج" />
            </label>
          </div>
          <h2 className="ch-catalog-group">{CATALOG_FILTERS.find((item) => item.id === catalogFilter)?.label}</h2>
          <div className="ch-catalog-grid">
            {CATALOG.filter((item) => (catalogFilter === "all" || item.group === catalogFilter) && `${item.title} ${item.detail}`.includes(catalogQuery.trim())).map((item) => (
              <article key={item.type} className={`ch-catalog-card is-${item.type}`}>
                <div className="ch-catalog-top">
                  <div>
                    {item.badge === "popular" && <span className="ch-catalog-badge">الأكثر استخدامًا</span>}
                    {item.badge === "beta" && <span className="ch-catalog-badge is-beta">تجريبي</span>}
                    <h3>{item.title}</h3>
                  </div>
                  <CatalogMark type={item.type} />
                </div>
                <p>{item.detail}</p>
                <button type="button" className="cmp-btn ch-catalog-connect" onClick={() => openForm(item.type)}>
                  {item.action}
                </button>
              </article>
            ))}
          </div>
          {CATALOG.filter((item) => (catalogFilter === "all" || item.group === catalogFilter) && `${item.title} ${item.detail}`.includes(catalogQuery.trim())).length === 0 && (
            <p className="ch-catalog-empty">لا توجد قناة في هذا التصنيف.</p>
          )}
        </section>
      )}

      {step === "form" && canManage && (
        <article className="ch-setup cmp-card">
          {saved ? (
            <div className="ch-setup-done">
              <h2>تم حفظ {catalogTitle}</h2>
              <p>{name} أصبحت ضمن قنواتي.</p>
              {type === "web_chat" && savedToken && <p dir="ltr">رمز الودجت: {savedToken}</p>}
              {readinessDetail && <p>{readinessDetail}</p>}
              {webhookUrl && <p dir="ltr">Webhook: {webhookUrl}</p>}
              {verifyToken && <p dir="ltr">Verify token: {verifyToken}</p>}
              <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => setStep("list")}>العودة إلى قنواتي</button>
            </div>
          ) : (
            <form className="ch-setup-form" onSubmit={create}>
              <div className="ch-setup-grid">
                <label>
                  <span>الفرع</span>
                  <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} required disabled={Boolean(createdId)}>
                    <option value="">اختر الفرع</option>
                    {(organizations.data ?? []).map((org) => (
                      <option key={org.id} value={org.id}>{org.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>اسم القناة</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: Olive O Love – المبيعات" required disabled={Boolean(createdId)} />
                </label>
                {type === "whatsapp" && (
                  <>
                    <label><span>WABA ID</span><input value={wabaId} onChange={(e) => setWabaId(e.target.value)} dir="ltr" required /></label>
                    <label><span>Phone Number ID</span><input value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} dir="ltr" required /></label>
                    <label><span>رقم واتساب</span><input value={displayPhone} onChange={(e) => setDisplayPhone(e.target.value)} dir="ltr" required /></label>
                    <label><span>الاسم المعتمد</span><input value={verifiedName} onChange={(e) => setVerifiedName(e.target.value)} /></label>
                  </>
                )}
                {(type === "instagram" || type === "messenger") && (
                  <label><span>معرف الصفحة</span><input value={pageId} onChange={(e) => setPageId(e.target.value)} dir="ltr" required /></label>
                )}
                {type === "instagram" && (
                  <label><span>معرف حساب إنستغرام</span><input value={igUserId} onChange={(e) => setIgUserId(e.target.value)} dir="ltr" placeholder="يُكتشف تلقائيًا إن تُرك فارغًا" /></label>
                )}
                {type === "tiktok" && (
                  <label><span>معرف النشاط التجاري</span><input value={appId} onChange={(e) => setAppId(e.target.value)} dir="ltr" placeholder="مطلوب للرد من الوارد" /></label>
                )}
                {type === "wechat" && (
                  <label><span>معرف التطبيق</span><input value={appId} onChange={(e) => setAppId(e.target.value)} dir="ltr" required /></label>
                )}
                {(type === "line" || type === "wechat") && (
                  <label><span>{type === "line" ? "سر القناة" : "سر التطبيق"}</span><input value={appSecret} onChange={(e) => setAppSecret(e.target.value)} dir="ltr" required /></label>
                )}
              </div>
              {type !== "web_chat" && type !== "wechat" && (
                <label>
                  <span>{type === "telegram" ? "رمز البوت" : type === "viber" ? "رمز المصادقة" : type === "line" ? "رمز القناة" : "رمز الوصول"}</span>
                  <textarea value={accessToken} onChange={(e) => setAccessToken(e.target.value)} dir="ltr" rows={4} required />
                </label>
              )}
              <p>{channelTypeHint(type)}</p>
              <button className="cmp-btn cmp-btn-primary" type="submit" disabled={creating || !organizationId || !name.trim()}>
                {creating ? "جاري الحفظ…" : "حفظ"}
              </button>
            </form>
          )}
        </article>
      )}

      {step === "list" && <>
      <section className="billing-per-channel-banner ready card">
        <div>
          <strong>فوترة MAC مستقلة لكل قناة</strong>
          <small>
            {canManageBilling
              ? "عدّل فوترة MAC لكل قناة من صفحة الفوترة — الجدول هنا للعرض السريع فقط."
              : "كل قناة لها اشتراك وحصة MAC وOver MAC منفصلة. التفاصيل في صفحة الفوترة."}
          </small>
        </div>
        <span className="billing-per-channel-badge">مستقل</span>
      </section>

      {board && (
        <section className="admin-stats-row admin-stats-row-brand">
          <article className="admin-stat-card admin-stat-card-brand">
            <span>دورة MAC</span>
            <strong>{formatMacCycleMonth(board.cycle_month)}</strong>
          </article>
          <article className="admin-stat-card admin-stat-card-brand">
            <span>MAC المجمّع</span>
            <strong>{formatMacBalance(board.mac_count, board.included_mac)}</strong>
          </article>
          <article className="admin-stat-card admin-stat-card-brand">
            <span>الرصيد المتبقي</span>
            <strong>{board.is_over_mac ? "تجاوز الحد" : board.mac_remaining.toLocaleString("ar")}</strong>
          </article>
          <article className="admin-stat-card admin-stat-card-brand">
            <span>{board.is_over_mac ? "رسوم Over MAC التقديرية" : "حالة الرصيد"}</span>
            <strong>
              {board.is_over_mac ? `$${board.estimated_over_mac_charge.toFixed(0)}` : "ضمن الخطة"}
            </strong>
          </article>
        </section>
      )}

      <section className="admin-stats-row admin-stats-row-brand">
        <article className="admin-stat-card admin-stat-card-brand"><span>إجمالي القنوات</span><strong>{stats.total}</strong></article>
        <article className="admin-stat-card admin-stat-card-brand"><span>WhatsApp</span><strong>{stats.whatsapp}</strong></article>
        <article className="admin-stat-card admin-stat-card-brand"><span>قنوات نشطة</span><strong>{stats.active}</strong></article>
        <article className="admin-stat-card admin-stat-card-brand"><span>WhatsApp متصل</span><strong>{stats.connected}</strong></article>
      </section>

      <section className={`channels-setup-banner ${setup.ready ? "ready" : "pending"}`}>
        <div>
          <strong>{setup.title}</strong>
          <small>{setup.detail}</small>
        </div>
        <span className="channels-setup-status">{setup.statusLabel}</span>
      </section>

      {boardPartial && (
        <section className="card admin-note-card">
          <p>تعذر تحميل تفاصيل MAC — القنوات معروضة من القائمة الأساسية. جرّب تحديث الصفحة.</p>
        </section>
      )}

      {board?.is_over_mac && (
        <section className="card admin-note-card">
          <p>
            إجمالي تجاوز MAC عبر القنوات: {board.over_mac_count.toLocaleString("ar")} MAC
            {" "}({board.over_mac_blocks} × 100) ·
            {" "}تقدير: ${board.estimated_over_mac_charge.toFixed(2)}
          </p>
        </section>
      )}

      <section className="card assignments-filter-card channels-filter-card">
        <div className="assignments-filter-bar">
          <div>
            <strong>تصفية حسب الفرع</strong>
            <small>اعرض قنوات فرع محدد</small>
          </div>
          <select
            value={branchFilter}
            onChange={(e) => {
              const value = e.target.value;
              setBranchFilter(value);
              if (value) setOrganizationId(value);
            }}
          >
            <option value="">كل الأفرع</option>
            {(organizations.data ?? []).map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </div>
      </section>

      <section className="card admin-table-card channels-table-card">
        <div className="admin-table-header assignments-table-title">
          <div>
            <h2>جدول القنوات</h2>
            <small>{filtered.length} قناة · MAC · WhatsApp · إجراءات</small>
          </div>
        </div>

        <div className="channels-table-toolbar">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الفرع أو رقم WhatsApp"
          />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">كل الأنواع</option>
            {CHANNEL_TYPE_OPTIONS.map((item) => (
              <option key={item} value={item}>{formatChannelType(item)}</option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">كل الحالات</option>
            <option value="active">نشطة</option>
            <option value="pending">قيد الإعداد</option>
            <option value="disconnected">غير متصلة</option>
            <option value="suspended">موقوفة</option>
          </select>
          <select value={macFilter} onChange={(e) => setMacFilter(e.target.value)}>
            <option value="">كل MAC</option>
            <option value="active">قنوات لها MAC</option>
            <option value="idle">بدون MAC</option>
            <option value="over">عند تجاوز الرصيد</option>
          </select>
          {(channelsQuery.isError || usageBoard.isError) && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                void channelsQuery.refetch();
                void usageBoard.refetch();
              }}
            >
              إعادة المحاولة
            </button>
          )}
        </div>

        <div className="admin-table-wrap">
          <table className="admin-erp-table channels-erp-table channels-erp-table-compact">
            <thead>
              <tr>
                <th>القناة</th>
                <th>الفرع</th>
                <th>النوع</th>
                <th>MAC</th>
                <th>WhatsApp Business</th>
                <th>حالة القناة</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={7} className="admin-table-empty">جاري التحميل…</td></tr>
              )}
              {loadError && (
                <tr>
                  <td colSpan={7} className="admin-table-empty">
                    تعذر تحميل القنوات. تحقق من الصلاحيات أو اتصال الخادم.
                  </td>
                </tr>
              )}
              {!isLoading && !loadError && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="admin-table-empty">
                    {visibleRows.length === 0
                      ? "لا توجد قنوات بعد. أضف قناة من الزر أعلاه."
                      : "لا توجد نتائج مطابقة للبحث أو التصفية."}
                  </td>
                </tr>
              )}
              {filtered.map((item) => (
                <tr key={item.channel_id}>
                  <td>
                    <div className="channels-name-cell">
                      <strong title={item.channel_name}>{item.channel_name}</strong>
                      {item.whatsapp_phone && <small dir="ltr">{item.whatsapp_phone}</small>}
                    </div>
                  </td>
                  <td>{orgMap.get(item.organization_id) ?? "—"}</td>
                  <td>
                    <span className={channelTypeClass(item.channel_type)}>{formatChannelType(item.channel_type)}</span>
                  </td>
                  <td>{renderMacCell(item)}</td>
                  <td>{renderWhatsAppCell(item)}</td>
                  <td>
                    <span className={channelStatusClass(item.channel_status)}>{formatChannelStatus(item.channel_status)}</span>
                  </td>
                  <td>
                    <div className="admin-actions channels-row-actions">
                      <Link to={`/channels/${item.channel_id}/mac`} className="secondary-button">
                        MAC
                      </Link>
                      {canManage && (() => {
                        const resume = resumeConnect(item);
                        if (resume && "href" in resume) return <Link to={resume.href} className="cmp-btn cmp-btn-sm cmp-btn-primary">إكمال الربط</Link>;
                        if (resume?.run === "messaging") return <button type="button" className="cmp-btn cmp-btn-sm cmp-btn-primary" onClick={() => openExisting(item)}>إكمال الربط</button>;
                        if (resume) return <button type="button" className="cmp-btn cmp-btn-sm cmp-btn-primary" onClick={() => activateWidget(item.channel_id)}>إكمال الربط</button>;
                        if (MESSAGING_TYPES.has(item.channel_type)) return <button type="button" className="secondary-button" onClick={() => openExisting(item)}>إعادة الفحص</button>;
                        if (item.channel_type === "whatsapp" && item.whatsapp_phone) {
                          return <Link to={`/whatsapp-connect?channel=${item.channel_id}`} className="secondary-button">الربط</Link>;
                        }
                        if (item.channel_type === "instagram") return <Link to={`/instagram-connect?channel=${item.channel_id}`} className="secondary-button">ربط IG</Link>;
                        if (item.channel_type === "messenger") return <Link to={`/messenger-connect?channel=${item.channel_id}`} className="secondary-button">ربط MSG</Link>;
                        if (item.channel_type === "web_chat") return <button type="button" className="secondary-button" onClick={() => activateWidget(item.channel_id)}>رمز الودجت</button>;
                        return null;
                      })()}
                      <Link to="/inbox" className="secondary-button">الوارد</Link>
                      {canManage && (
                        <button
                          type="button"
                          className="secondary-button channels-archive-btn"
                          onClick={() => void archiveChannel(item)}
                        >
                          أرشفة
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      </>}
      </div>
    </main>
  );
}
