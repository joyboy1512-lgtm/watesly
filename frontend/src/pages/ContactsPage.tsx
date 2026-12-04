import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import {
  CONTACTS_LIST_LIMIT,
  CONTACTS_PAGE_SIZE,
  buildSegmentFilterJson,
  contactDisplayLabel,
  contactInitials,
  downloadContactsExport,
  downloadContactsImportTemplate,
  formatContactDate,
  formatGenderLabel,
  formatLifecycleStage,
  formatWhatsAppStatus,
  LIFECYCLE_LABELS,
  openContactConversation,
  tagChipColor,
  WHATSAPP_STATUS_LABELS,
  whatsappStatusTone,
  type Channel,
  type Contact,
  type ContactStats,
  type Organization,
  type Tag
} from "../lib/contactHelpers";
import Icon from "../components/Icon";
import ContactsSegmentsModal from "../components/ContactsSegmentsModal";
import SearchableMultiFilter, {
  parseMultiParam,
  serializeMultiParam
} from "../components/SearchableMultiFilter";
import { slugifyInterestLabel, type InterestCategory } from "../lib/interestHelpers";
import { toastStore } from "../stores/toast";

type CampaignOption = { id: string; name: string };

type Segment = { id: string; name: string; filter_json: Record<string, unknown> };
type SegmentCount = { segment_id: string; count: number };
type DuplicateGroup = { phone: string; contact_ids: string[]; count: number };
type CustomField = { id: string; field_key: string; label: string; field_type: string };

type ContactColumnKey =
  | "whatsapp_status"
  | "lifecycle"
  | "gender"
  | "phone"
  | "region"
  | "email"
  | "organization"
  | "channel"
  | "tags"
  | "interests"
  | "last_campaign"
  | "marketing"
  | "created_at";

const CONTACT_COLUMN_OPTIONS: Array<{ key: ContactColumnKey; label: string }> = [
  { key: "whatsapp_status", label: "حالة واتساب" },
  { key: "lifecycle", label: "المرحلة" },
  { key: "gender", label: "الجنس" },
  { key: "phone", label: "الهاتف" },
  { key: "region", label: "المنطقة" },
  { key: "email", label: "البريد" },
  { key: "organization", label: "الفرع" },
  { key: "channel", label: "القناة" },
  { key: "tags", label: "التصنيفات" },
  { key: "interests", label: "الاهتمامات" },
  { key: "last_campaign", label: "آخر حملة" },
  { key: "marketing", label: "التسويق" },
  { key: "created_at", label: "تاريخ الإضافة" }
];

const DEFAULT_VISIBLE_COLUMNS: ContactColumnKey[] = CONTACT_COLUMN_OPTIONS.map((item) => item.key);
const PAGE_SIZE_OPTIONS = [25, 50, 80, 100, 200] as const;
const PAGE_SIZE_STORAGE_KEY = "watesly.contacts.pageSize";
const COLUMNS_STORAGE_KEY = "watesly.contacts.visibleColumns";

function loadPageSize(): number {
  const raw = Number(localStorage.getItem(PAGE_SIZE_STORAGE_KEY) || CONTACTS_PAGE_SIZE);
  return PAGE_SIZE_OPTIONS.includes(raw as (typeof PAGE_SIZE_OPTIONS)[number]) ? raw : CONTACTS_PAGE_SIZE;
}

function loadVisibleColumns(): Set<ContactColumnKey> {
  try {
    const raw = localStorage.getItem(COLUMNS_STORAGE_KEY);
    if (!raw) return new Set(DEFAULT_VISIBLE_COLUMNS);
    const parsed = JSON.parse(raw) as string[];
    const valid = parsed.filter((item): item is ContactColumnKey =>
      CONTACT_COLUMN_OPTIONS.some((col) => col.key === item)
    );
    return new Set(valid.length ? valid : DEFAULT_VISIBLE_COLUMNS);
  } catch {
    return new Set(DEFAULT_VISIBLE_COLUMNS);
  }
}

export default function ContactsPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [channelFilters, setChannelFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("channel_ids") ?? searchParams.get("channel_id"))
  );
  const [organizationFilters, setOrganizationFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("organization_ids") ?? searchParams.get("organization_id"))
  );
  const [tagFilters, setTagFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("tag_ids") ?? searchParams.get("tag_id"))
  );
  const [interestFilters, setInterestFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("interest_ids") ?? searchParams.get("interest_id"))
  );
  const [segmentFilter, setSegmentFilter] = useState(searchParams.get("segment_id") ?? "");
  const [lifecycleFilters, setLifecycleFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("lifecycle_stages") ?? searchParams.get("lifecycle_stage"))
  );
  const [regionFilters, setRegionFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("regions") ?? searchParams.get("region"))
  );
  const [whatsappStatusFilters, setWhatsappStatusFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("whatsapp_statuses") ?? searchParams.get("whatsapp_status"))
  );
  const [lastCampaignFilters, setLastCampaignFilters] = useState<string[]>(() =>
    parseMultiParam(searchParams.get("last_campaign_ids"))
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(loadPageSize);
  const [visibleColumns, setVisibleColumns] = useState<Set<ContactColumnKey>>(loadVisibleColumns);
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const columnsMenuRef = useRef<HTMLDivElement>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTagId, setBulkTagId] = useState("");
  const [bulkInterestId, setBulkInterestId] = useState("");
  const [groupName, setGroupName] = useState("");
  const [groupBusy, setGroupBusy] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [segmentsModalOpen, setSegmentsModalOpen] = useState(false);
  const [segmentName, setSegmentName] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [fieldLabel, setFieldLabel] = useState("");

  useEffect(() => {
    localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  useEffect(() => {
    localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(Array.from(visibleColumns)));
  }, [visibleColumns]);

  useEffect(() => {
    if (!columnsMenuOpen) return;
    function onDocClick(event: MouseEvent) {
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(event.target as Node)) {
        setColumnsMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [columnsMenuOpen]);

  useEffect(() => {
    const fromCreate = (location.state as { fromCreate?: boolean } | null)?.fromCreate;
    if (!fromCreate) return;
    setSearch("");
    setDebouncedSearch("");
    setPage(1);
    setSelectedIds(new Set());
  }, [location.state]);

  useEffect(() => {
    const query = searchParams.get("q");
    if (query) setSearch(query);
    const segment = searchParams.get("segment_id");
    if (segment) setSegmentFilter(segment);
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [
    debouncedSearch,
    channelFilters,
    organizationFilters,
    tagFilters,
    interestFilters,
    segmentFilter,
    lifecycleFilters,
    regionFilters,
    whatsappStatusFilters,
    lastCampaignFilters
  ]);

  const hasColumnFilters =
    organizationFilters.length > 0 ||
    channelFilters.length > 0 ||
    tagFilters.length > 0 ||
    interestFilters.length > 0 ||
    lifecycleFilters.length > 0 ||
    regionFilters.length > 0 ||
    whatsappStatusFilters.length > 0 ||
    lastCampaignFilters.length > 0 ||
    Boolean(segmentFilter) ||
    Boolean(debouncedSearch);

  function syncFilterParams(patch: Record<string, string[] | string>) {
    const next = new URLSearchParams(searchParams);
    const multiKeys = [
      "channel_ids",
      "organization_ids",
      "tag_ids",
      "interest_ids",
      "lifecycle_stages",
      "regions",
      "whatsapp_statuses",
      "last_campaign_ids"
    ];
    const singularKeys = [
      "channel_id",
      "organization_id",
      "tag_id",
      "interest_id",
      "lifecycle_stage",
      "region",
      "whatsapp_status"
    ];
    for (const key of singularKeys) next.delete(key);
    for (const [key, value] of Object.entries(patch)) {
      if (Array.isArray(value)) {
        const serialized = serializeMultiParam(value);
        if (serialized) next.set(key, serialized);
        else next.delete(key);
      } else if (value) {
        next.set(key, value);
      } else {
        next.delete(key);
      }
    }
    for (const key of multiKeys) {
      if (!(key in patch) && !next.get(key)) next.delete(key);
    }
    setSearchParams(next, { replace: true });
  }

  function onSegmentFilterChange(value: string) {
    setSegmentFilter(value);
    const next = new URLSearchParams(searchParams);
    if (value) next.set("segment_id", value);
    else next.delete("segment_id");
    setSearchParams(next, { replace: true });
  }

  const organizations = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => (await api.get<Organization[]>("/organizations")).data
  });
  const channels = useQuery({
    queryKey: ["channels"],
    queryFn: async () => (await api.get<Channel[]>("/channels")).data
  });
  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: async () => (await api.get<Tag[]>("/inbox-tools/tags")).data
  });
  const interests = useQuery({
    queryKey: ["interests"],
    queryFn: async () => (await api.get<InterestCategory[]>("/platform/interests")).data
  });
  const contacts = useQuery({
    queryKey: [
      "contacts",
      debouncedSearch,
      channelFilters,
      organizationFilters,
      tagFilters,
      interestFilters,
      segmentFilter,
      lifecycleFilters,
      regionFilters,
      whatsappStatusFilters,
      lastCampaignFilters
    ],
    queryFn: async () => {
      const params: Record<string, string | number> = { limit: CONTACTS_LIST_LIMIT };
      if (debouncedSearch) params.q = debouncedSearch;
      if (channelFilters.length === 1) params.channel_id = channelFilters[0];
      if (channelFilters.length > 1) params.channel_ids = serializeMultiParam(channelFilters);
      if (organizationFilters.length === 1) params.organization_id = organizationFilters[0];
      if (organizationFilters.length > 1) params.organization_ids = serializeMultiParam(organizationFilters);
      if (tagFilters.length === 1) params.tag_id = tagFilters[0];
      if (tagFilters.length > 1) params.tag_ids = serializeMultiParam(tagFilters);
      if (interestFilters.length === 1) params.interest_id = interestFilters[0];
      if (interestFilters.length > 1) params.interest_ids = serializeMultiParam(interestFilters);
      if (segmentFilter) params.segment_id = segmentFilter;
      if (lifecycleFilters.length === 1) params.lifecycle_stage = lifecycleFilters[0];
      if (lifecycleFilters.length > 1) params.lifecycle_stages = serializeMultiParam(lifecycleFilters);
      if (regionFilters.length === 1) params.region = regionFilters[0];
      if (regionFilters.length > 1) params.regions = serializeMultiParam(regionFilters);
      if (whatsappStatusFilters.length === 1) params.whatsapp_status = whatsappStatusFilters[0];
      if (whatsappStatusFilters.length > 1) params.whatsapp_statuses = serializeMultiParam(whatsappStatusFilters);
      if (lastCampaignFilters.length) params.last_campaign_ids = serializeMultiParam(lastCampaignFilters);
      return (await api.get<Contact[]>("/contacts", { params })).data;
    },
    refetchOnMount: "always"
  });
  const regions = useQuery({
    queryKey: ["contact-regions", organizationFilters, channelFilters],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (organizationFilters.length === 1) params.organization_id = organizationFilters[0];
      if (channelFilters.length === 1) params.channel_id = channelFilters[0];
      return (await api.get<Array<{ region: string; count: number }>>("/contacts/regions", { params })).data;
    }
  });
  const campaignOptions = useQuery({
    queryKey: ["campaigns", "filter-options"],
    queryFn: async () => (await api.get<CampaignOption[]>("/campaigns")).data
  });
  const stats = useQuery({
    queryKey: ["contacts-stats"],
    queryFn: async () => (await api.get<ContactStats>("/contacts/stats")).data
  });
  const duplicates = useQuery({
    queryKey: ["contacts-duplicates"],
    queryFn: async () => (await api.get<DuplicateGroup[]>("/contacts/duplicates")).data
  });
  const segments = useQuery({
    queryKey: ["segments"],
    queryFn: async () => (await api.get<Segment[]>("/platform/segments")).data
  });
  const segmentCounts = useQuery({
    queryKey: ["segment-counts", segments.data?.map((s) => s.id).join(",")],
    enabled: Boolean(segments.data?.length),
    queryFn: async () => {
      const items = segments.data ?? [];
      const results = await Promise.all(
        items.map(async (segment) => {
          const response = await api.get<SegmentCount>(`/platform/segments/${segment.id}/count`);
          return { id: segment.id, count: response.data.count };
        })
      );
      return new Map(results.map((item) => [item.id, item.count]));
    }
  });
  const customFields = useQuery({
    queryKey: ["custom-fields"],
    queryFn: async () => (await api.get<CustomField[]>("/platform/custom-fields")).data,
    enabled: advancedOpen
  });

  const orgMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const org of organizations.data ?? []) map.set(org.id, org.name);
    return map;
  }, [organizations.data]);

  const channelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const channel of channels.data ?? []) map.set(channel.id, channel.name);
    return map;
  }, [channels.data]);

  const duplicatePhones = useMemo(() => {
    return new Set((duplicates.data ?? []).map((group) => group.phone));
  }, [duplicates.data]);

  const rows = contacts.data ?? [];
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const pageEnd = Math.min(safePage * pageSize, total);
  const paginatedRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const visibleColumnCount = 3 + visibleColumns.size; // check + name + actions + toggles

  function isColumnVisible(key: ContactColumnKey) {
    return visibleColumns.has(key);
  }

  function toggleColumn(key: ContactColumnKey) {
    setVisibleColumns((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        if (next.size <= 1) return current;
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function changePageSize(nextSize: number) {
    setPageSize(nextSize);
    setPage(1);
  }
  const pageIds = paginatedRows.map((item) => item.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const somePageSelected = pageIds.some((id) => selectedIds.has(id));
  const selectedCount = selectedIds.size;
  const selectedContacts = rows.filter((item) => selectedIds.has(item.id));

  function toggleRow(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePageSelection() {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allPageSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
    setBulkTagId("");
  }

  async function handleExportAll() {
    await downloadContactsExport();
  }

  async function handleExportSelected() {
    if (!selectedContacts.length) return;
    try {
      await downloadContactsExport([...selectedIds]);
      toastStore.getState().show(`تم تحميل ${selectedContacts.length} عميل.`, "success");
    } catch {
      // API errors are surfaced by the axios interceptor.
    }
  }

  async function bulkDelete() {
    if (!selectedCount) return;
    if (!window.confirm(`حذف ${selectedCount} عميل؟`)) return;
    try {
      await Promise.all([...selectedIds].map((id) => api.delete(`/contacts/${id}`)));
      await client.invalidateQueries({ queryKey: ["contacts"] });
      clearSelection();
      toastStore.getState().show("تم حذف العملاء المحدّدين.", "success");
    } catch {
      toastStore.getState().show("تعذر حذف بعض العملاء.", "error");
    }
  }

  async function bulkAddTag() {
    if (!bulkTagId || !selectedCount) return;
    try {
      await Promise.all([...selectedIds].map((id) => api.post(`/contacts/${id}/tags/${bulkTagId}`)));
      await client.invalidateQueries({ queryKey: ["contact-tags"] });
      setBulkTagId("");
      toastStore.getState().show("تمت إضافة الوسم للمحدّدين.", "success");
    } catch {
      toastStore.getState().show("تعذر إضافة الوسم.", "error");
    }
  }

  async function bulkAddInterest() {
    if (!bulkInterestId || !selectedCount) return;
    try {
      await Promise.all(
        [...selectedIds].map(async (id) => {
          const current = await api.get<InterestCategory[]>(`/contacts/${id}/interests`);
          const nextIds = Array.from(new Set([...current.data.map((item) => item.id), bulkInterestId]));
          await api.put(`/contacts/${id}/interests`, { interest_ids: nextIds });
        })
      );
      await client.invalidateQueries({ queryKey: ["contact-interests"] });
      await client.invalidateQueries({ queryKey: ["contacts"] });
      setBulkInterestId("");
      toastStore.getState().show("تمت إضافة الاهتمام للمحدّدين.", "success");
    } catch {
      toastStore.getState().show("تعذر إضافة الاهتمام.", "error");
    }
  }

  async function createGroupFromSelected() {
    const name = groupName.trim();
    if (!name || !selectedCount) return;
    const selectedRows = rows.filter((item) => selectedIds.has(item.id));
    const organizationId = organizationFilters[0] || selectedRows[0]?.organization_id;
    if (!organizationId) {
      toastStore.getState().show("اختر الفرع أولاً أو حدّد عملاء من نفس الفرع.", "error");
      return;
    }
    const mixedOrg = selectedRows.some((item) => item.organization_id !== organizationId);
    if (mixedOrg) {
      toastStore.getState().show("أنشئ المجموعة لعملاء من نفس الفرع فقط.", "error");
      return;
    }
    setGroupBusy(true);
    try {
      const response = await api.post<{ name: string; tagged: number }>("/contacts/groups", {
        name,
        organization_id: organizationId,
        contact_ids: [...selectedIds]
      });
      setGroupName("");
      await client.invalidateQueries({ queryKey: ["tags"] });
      await client.invalidateQueries({ queryKey: ["contact-tags"] });
      await client.invalidateQueries({ queryKey: ["contacts"] });
      toastStore.getState().show(
        `تم إنشاء المجموعة «${response.data.name}» وإضافة ${response.data.tagged} عميل.`,
        "success"
      );
    } catch {
      toastStore.getState().show("تعذر إنشاء المجموعة.", "error");
    } finally {
      setGroupBusy(false);
    }
  }

  async function createSegment(event: FormEvent) {
    event.preventDefault();
    await api.post("/platform/segments", {
      name: segmentName,
      filter_json: buildSegmentFilterJson({
        search: debouncedSearch,
        organization_id: organizationFilters[0],
        channel_id: channelFilters[0],
        tag_id: tagFilters[0],
        interest_id: interestFilters[0],
        lifecycle_stage: lifecycleFilters[0]
      })
    });
    setSegmentName("");
    await client.invalidateQueries({ queryKey: ["segments"] });
    toastStore.getState().show("تم إنشاء الشريحة.", "success");
  }

  async function createField(event: FormEvent) {
    event.preventDefault();
    await api.post("/platform/custom-fields", { field_key: fieldKey, label: fieldLabel, entity_type: "contact" });
    setFieldKey("");
    setFieldLabel("");
    await client.invalidateQueries({ queryKey: ["custom-fields"] });
  }

  return (
    <main className="page contacts-page contacts-erp-page">
      <section className="contacts-erp-shell">
        <header className="contacts-erp-header">
          <div className="contacts-erp-title-block">
            <span className="contacts-erp-eyebrow">جهات الاتصال</span>
            <h1>العملاء</h1>
          </div>
          <Link to="/reports?tab=customers" className="contacts-erp-btn">تقارير العملاء</Link>
        </header>

        {stats.data && (
          <section className="brand-stat-row admin-stats-row admin-stats-row-brand contacts-stats-brand">
            <article className="brand-stat-card admin-stat-card admin-stat-card-brand">
              <span className="brand-stat-label">إجمالي العملاء</span>
              <strong className="brand-stat-value">{stats.data.total.toLocaleString("ar")}</strong>
            </article>
            <article className="brand-stat-card admin-stat-card admin-stat-card-brand">
              <span className="brand-stat-label">جدد هذا الأسبوع</span>
              <strong className="brand-stat-value">{stats.data.new_this_week.toLocaleString("ar")}</strong>
            </article>
            <article className="brand-stat-card admin-stat-card admin-stat-card-brand">
              <span className="brand-stat-label">بدون اسم</span>
              <strong className="brand-stat-value">{stats.data.without_name.toLocaleString("ar")}</strong>
            </article>
            <article className="brand-stat-card admin-stat-card admin-stat-card-brand">
              <span className="brand-stat-label">غير نشط (30 يوم)</span>
              <strong className="brand-stat-value">{stats.data.inactive_30d.toLocaleString("ar")}</strong>
            </article>
          </section>
        )}

        <div className="contacts-erp-toolbar">
          <div className="contacts-erp-actions">
            <Link to="/contacts/new" className="contacts-erp-btn contacts-erp-btn-primary">
              إنشاء عميل جديد
            </Link>
            <Link to="/contacts/import" className="contacts-erp-btn">
              رفع Excel
            </Link>
            <button type="button" className="contacts-erp-btn" onClick={() => setSegmentsModalOpen(true)}>
              الشرائح
            </button>
            <button
              type="button"
              className="contacts-erp-btn"
              onClick={() => void downloadContactsImportTemplate().catch(() => toastStore.getState().show("تعذر تحميل القالب.", "error"))}
            >
              قالب Excel
            </button>
            <button type="button" className="contacts-erp-btn contacts-erp-btn-icon" onClick={() => void handleExportAll()} title="تحميل الكل">
              ⬇ تحميل
            </button>
            {selectedCount > 0 && (
              <>
                <span className="contacts-selection-badge">{selectedCount} محدّد</span>
                <button type="button" className="contacts-erp-btn" onClick={() => void handleExportSelected()}>
                  تحميل المحدّد
                </button>
                <div className="contacts-bulk-tag">
                  <select value={bulkTagId} onChange={(e) => setBulkTagId(e.target.value)}>
                    <option value="">إضافة تصنيف…</option>
                    {(tags.data ?? []).map((tag) => (
                      <option key={tag.id} value={tag.id}>{tag.name}</option>
                    ))}
                  </select>
                  <button type="button" className="contacts-erp-btn" disabled={!bulkTagId} onClick={() => void bulkAddTag()}>
                    تطبيق
                  </button>
                </div>
                <div className="contacts-bulk-tag">
                  <select value={bulkInterestId} onChange={(e) => setBulkInterestId(e.target.value)}>
                    <option value="">إضافة اهتمام…</option>
                    {(interests.data ?? []).map((interest) => (
                      <option key={interest.id} value={interest.id}>{interest.label}</option>
                    ))}
                  </select>
                  <button type="button" className="contacts-erp-btn" disabled={!bulkInterestId} onClick={() => void bulkAddInterest()}>
                    تطبيق
                  </button>
                </div>
                <div className="contacts-bulk-tag">
                  <input
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="اسم مجموعة جديدة…"
                    aria-label="اسم مجموعة جديدة"
                  />
                  <button
                    type="button"
                    className="contacts-erp-btn contacts-erp-btn-primary"
                    disabled={!groupName.trim() || groupBusy}
                    onClick={() => void createGroupFromSelected()}
                  >
                    {groupBusy ? "جاري…" : "إنشاء مجموعة"}
                  </button>
                </div>
                <Link
                  to={`/campaigns?action=create&contact_ids=${[...selectedIds].join(",")}`}
                  className="contacts-erp-btn contacts-erp-btn-primary"
                >
                  إنشاء حملة
                </Link>
                <button type="button" className="contacts-erp-btn contacts-erp-btn-danger" onClick={() => void bulkDelete()}>
                  حذف
                </button>
                <button type="button" className="contacts-erp-btn contacts-erp-btn-ghost" onClick={clearSelection}>
                  إلغاء التحديد
                </button>
              </>
            )}
          </div>

          <div className="contacts-erp-meta">
            <select
              value={segmentFilter}
              onChange={(e) => onSegmentFilterChange(e.target.value)}
              className="contacts-erp-channel-filter"
              aria-label="تصفية حسب الشريحة"
            >
              <option value="">كل الشرائح</option>
              {(segments.data ?? []).map((segment) => (
                <option key={segment.id} value={segment.id}>
                  {segment.name}
                  {segmentCounts.data?.has(segment.id) ? ` (${segmentCounts.data.get(segment.id)})` : ""}
                </option>
              ))}
            </select>
            <div className="contacts-erp-search">
              <Icon name="search" size={16} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث…"
                aria-label="بحث في العملاء"
              />
            </div>
            <div className="contacts-erp-pagination">
              <label className="contacts-page-size">
                <span>عرض</span>
                <select
                  value={pageSize}
                  aria-label="عدد الصفوف في الصفحة"
                  onChange={(e) => changePageSize(Number(e.target.value))}
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
              <span>{total === 0 ? "0 / 0" : `${pageStart}-${pageEnd} / ${total.toLocaleString("ar")}`}</span>
              <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="السابق">
                ‹
              </button>
              <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} aria-label="التالي">
                ›
              </button>
            </div>
          </div>
        </div>

        <div className="contacts-erp-table-wrap">
          {contacts.isLoading && (
            <div className="contacts-erp-loading">
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="contacts-erp-skeleton-row" />
              ))}
            </div>
          )}

          {contacts.isError && (
            <div className="contacts-erp-empty">
              <strong>تعذر تحميل العملاء</strong>
              <button type="button" className="contacts-erp-btn" onClick={() => void contacts.refetch()}>إعادة المحاولة</button>
            </div>
          )}

          {!contacts.isLoading && !contacts.isError && total === 0 && !hasColumnFilters && (
            <div className="contacts-erp-empty">
              <strong>لا يوجد عملاء</strong>
              <p>ابدأ بإنشاء عميل أو رفع ملف Excel.</p>
              <div className="contacts-erp-actions">
                <Link to="/contacts/new" className="contacts-erp-btn contacts-erp-btn-primary">إنشاء عميل جديد</Link>
                <Link to="/contacts/import" className="contacts-erp-btn">رفع Excel</Link>
              </div>
            </div>
          )}

          {!contacts.isLoading && !contacts.isError && (total > 0 || hasColumnFilters) && (
            <table className="contacts-erp-table contacts-erp-table-filter-headers contacts-erp-table-centered">
              <thead>
                <tr>
                  <th className="contacts-col-check">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      ref={(input) => {
                        if (input) input.indeterminate = somePageSelected && !allPageSelected;
                      }}
                      onChange={togglePageSelection}
                      aria-label="تحديد الصفحة"
                    />
                  </th>
                  <th>الاسم</th>
                  {isColumnVisible("whatsapp_status") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="حالة واتساب"
                        allLabel="كل الحالات"
                        values={whatsappStatusFilters}
                        options={Object.entries(WHATSAPP_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
                        onChange={(values) => {
                          setWhatsappStatusFilters(values);
                          syncFilterParams({ whatsapp_statuses: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("lifecycle") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="المرحلة"
                        allLabel="كل المراحل"
                        values={lifecycleFilters}
                        options={Object.entries(LIFECYCLE_LABELS).map(([value, label]) => ({ value, label }))}
                        onChange={(values) => {
                          setLifecycleFilters(values);
                          syncFilterParams({ lifecycle_stages: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("gender") && <th>الجنس</th>}
                  {isColumnVisible("phone") && <th>الهاتف</th>}
                  {isColumnVisible("region") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="المنطقة"
                        allLabel="كل المناطق"
                        values={regionFilters}
                        options={(regions.data ?? []).map((item) => ({
                          value: item.region,
                          label: `${item.region} (${item.count.toLocaleString("ar")})`
                        }))}
                        onChange={(values) => {
                          setRegionFilters(values);
                          syncFilterParams({ regions: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("email") && <th>البريد</th>}
                  {isColumnVisible("organization") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="الفرع"
                        allLabel="كل الأفرع"
                        values={organizationFilters}
                        options={(organizations.data ?? []).map((org) => ({ value: org.id, label: org.name }))}
                        onChange={(values) => {
                          setOrganizationFilters(values);
                          syncFilterParams({ organization_ids: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("channel") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="القناة"
                        allLabel="كل القنوات"
                        values={channelFilters}
                        options={(channels.data ?? []).map((channel) => ({ value: channel.id, label: channel.name }))}
                        onChange={(values) => {
                          setChannelFilters(values);
                          syncFilterParams({ channel_ids: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("tags") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="التصنيفات"
                        allLabel="كل التصنيفات"
                        values={tagFilters}
                        options={(tags.data ?? []).map((tag) => ({ value: tag.id, label: tag.name }))}
                        onChange={(values) => {
                          setTagFilters(values);
                          syncFilterParams({ tag_ids: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("interests") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="الاهتمامات"
                        allLabel="كل الاهتمامات"
                        values={interestFilters}
                        options={(interests.data ?? []).map((interest) => ({ value: interest.id, label: interest.label }))}
                        onChange={(values) => {
                          setInterestFilters(values);
                          syncFilterParams({ interest_ids: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("last_campaign") && (
                    <th className="contacts-th-filter">
                      <SearchableMultiFilter
                        variant="header"
                        label="آخر حملة"
                        allLabel="كل الحملات"
                        values={lastCampaignFilters}
                        options={(campaignOptions.data ?? []).map((item) => ({ value: item.id, label: item.name }))}
                        onChange={(values) => {
                          setLastCampaignFilters(values);
                          syncFilterParams({ last_campaign_ids: values });
                        }}
                      />
                    </th>
                  )}
                  {isColumnVisible("marketing") && <th>التسويق</th>}
                  {isColumnVisible("created_at") && <th>تاريخ الإضافة</th>}
                  <th className="contacts-col-actions">
                    <div className="contacts-columns-menu" ref={columnsMenuRef}>
                      <button
                        type="button"
                        className="contacts-columns-trigger"
                        aria-expanded={columnsMenuOpen}
                        aria-haspopup="menu"
                        title="إظهار / إخفاء الأعمدة"
                        onClick={() => setColumnsMenuOpen((value) => !value)}
                      >
                        ☰
                      </button>
                      {columnsMenuOpen && (
                        <div className="contacts-columns-dropdown" role="menu" aria-label="أعمدة الجدول">
                          <strong>الأعمدة الظاهرة</strong>
                          {CONTACT_COLUMN_OPTIONS.map((item) => (
                            <label key={item.key} className="contacts-columns-option">
                              <input
                                type="checkbox"
                                checked={isColumnVisible(item.key)}
                                onChange={() => toggleColumn(item.key)}
                              />
                              <span>{item.label}</span>
                            </label>
                          ))}
                          <button
                            type="button"
                            className="contacts-erp-btn"
                            onClick={() => setVisibleColumns(new Set(DEFAULT_VISIBLE_COLUMNS))}
                          >
                            إظهار الكل
                          </button>
                        </div>
                      )}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={visibleColumnCount} className="admin-table-empty">
                      لا يوجد عملاء مطابقون للفلاتر الحالية.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((item) => (
                    <ContactRow
                      key={item.id}
                      contact={item}
                      tags={tags.data ?? []}
                      interests={interests.data ?? []}
                      organizationName={orgMap.get(item.organization_id) ?? "—"}
                      channelName={channelMap.get(item.channel_id) ?? "—"}
                      selected={selectedIds.has(item.id)}
                      isDuplicate={duplicatePhones.has(item.external_address)}
                      visibleColumns={visibleColumns}
                      onToggleSelect={() => toggleRow(item.id)}
                      onMessage={async () => {
                        try {
                          const conversationId = await openContactConversation(item.id);
                          navigate(`/inbox?conversation=${conversationId}`);
                        } catch {
                          toastStore.getState().show("تعذر فتح المحادثة.", "error");
                        }
                      }}
                    />
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <ContactsSegmentsModal
        open={segmentsModalOpen}
        onClose={() => setSegmentsModalOpen(false)}
        segments={segments.data ?? []}
        segmentCounts={segmentCounts.data}
        organizations={organizations.data ?? []}
        channels={channels.data ?? []}
        tags={tags.data ?? []}
        activeFilters={{
          search: debouncedSearch,
          organization_id: organizationFilters[0] || undefined,
          channel_id: channelFilters[0] || undefined,
          tag_id: tagFilters[0] || undefined,
          interest_id: interestFilters[0] || undefined,
          lifecycle_stage: lifecycleFilters[0] || undefined
        }}
        onApplySegment={(segmentId) => onSegmentFilterChange(segmentId)}
      />

      <details
        className="contacts-advanced-accordion"
        open={advancedOpen}
        onToggle={(event) => setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}
      >
        <summary>إعدادات متقدمة — الشرائح والحقول المخصصة</summary>
        <div className="contacts-advanced-grid">
          <div className="contacts-advanced-panel">
            <h3>الشرائح</h3>
            <form className="stack-form" onSubmit={(e) => void createSegment(e)}>
              <label className="field-label">
                <span>اسم الشريحة</span>
                <input value={segmentName} onChange={(e) => setSegmentName(e.target.value)} placeholder="مثال: عملاء الكويت" required />
              </label>
              <button type="submit" className="contacts-erp-btn">حفظ الشريحة</button>
            </form>
            <ul className="contacts-mini-list">
              {(segments.data ?? []).map((s) => (
                <li key={s.id}>
                  <button type="button" className="contacts-segment-link" onClick={() => onSegmentFilterChange(s.id)}>
                    {s.name}
                    {segmentCounts.data?.has(s.id) ? ` (${segmentCounts.data.get(s.id)})` : ""}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="contacts-advanced-panel">
            <h3>حقول مخصصة</h3>
            <form className="stack-form" onSubmit={(e) => void createField(e)}>
              <label className="field-label">
                <span>مفتاح الحقل</span>
                <input value={fieldKey} onChange={(e) => setFieldKey(e.target.value)} placeholder="city" dir="ltr" required />
              </label>
              <label className="field-label">
                <span>التسمية</span>
                <input value={fieldLabel} onChange={(e) => setFieldLabel(e.target.value)} placeholder="المدينة" required />
              </label>
              <button type="submit" className="contacts-erp-btn">إضافة حقل</button>
            </form>
            <ul className="contacts-mini-list">
              {(customFields.data ?? []).map((f) => (
                <li key={f.id}>{f.label} <span dir="ltr">({f.field_key})</span></li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </main>
  );
}

function ContactRow({
  contact,
  tags,
  interests,
  organizationName,
  channelName,
  selected,
  isDuplicate,
  visibleColumns,
  onToggleSelect,
  onMessage
}: {
  contact: Contact;
  tags: Tag[];
  interests: InterestCategory[];
  organizationName: string;
  channelName: string;
  selected: boolean;
  isDuplicate: boolean;
  visibleColumns: Set<ContactColumnKey>;
  onToggleSelect: () => void;
  onMessage: () => void;
}) {
  function show(key: ContactColumnKey) {
    return visibleColumns.has(key);
  }
  const client = useQueryClient();
  const [tagOpen, setTagOpen] = useState(false);
  const [interestOpen, setInterestOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newInterestLabel, setNewInterestLabel] = useState("");
  const [creatingTag, setCreatingTag] = useState(false);
  const [creatingInterest, setCreatingInterest] = useState(false);
  const tagRef = useRef<HTMLDivElement>(null);
  const interestRef = useRef<HTMLDivElement>(null);

  const contactTags = useQuery({
    queryKey: ["contact-tags", contact.id],
    queryFn: async () => (await api.get<Tag[]>(`/contacts/${contact.id}/tags`)).data
  });

  const contactInterests = useQuery({
    queryKey: ["contact-interests", contact.id],
    queryFn: async () => (await api.get<InterestCategory[]>(`/contacts/${contact.id}/interests`)).data
  });

  useEffect(() => {
    if (!tagOpen) return;
    function onDocClick(event: MouseEvent) {
      if (tagRef.current && !tagRef.current.contains(event.target as Node)) setTagOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [tagOpen]);

  useEffect(() => {
    if (!interestOpen) return;
    function onDocClick(event: MouseEvent) {
      if (interestRef.current && !interestRef.current.contains(event.target as Node)) setInterestOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [interestOpen]);

  async function addTag(tagId: string) {
    await api.post(`/contacts/${contact.id}/tags/${tagId}`);
    await client.invalidateQueries({ queryKey: ["contact-tags", contact.id] });
    await client.invalidateQueries({ queryKey: ["contacts"] });
  }

  async function removeTag(tagId: string) {
    await api.delete(`/contacts/${contact.id}/tags/${tagId}`);
    await client.invalidateQueries({ queryKey: ["contact-tags", contact.id] });
    await client.invalidateQueries({ queryKey: ["contacts"] });
  }

  async function createAndAssignTag() {
    const name = newTagName.trim();
    if (!name) return;
    setCreatingTag(true);
    try {
      const created = await api.post<Tag>("/inbox-tools/tags", {
        organization_id: contact.organization_id,
        name
      });
      await api.post(`/contacts/${contact.id}/tags/${created.data.id}`);
      setNewTagName("");
      await client.invalidateQueries({ queryKey: ["tags"] });
      await client.invalidateQueries({ queryKey: ["contact-tags", contact.id] });
      await client.invalidateQueries({ queryKey: ["contacts"] });
      toastStore.getState().show("تم إنشاء التصنيف وإضافته.", "success");
    } catch {
      toastStore.getState().show("تعذر إنشاء التصنيف.", "error");
    } finally {
      setCreatingTag(false);
    }
  }

  async function saveInterestIds(nextIds: string[]) {
    await api.put(`/contacts/${contact.id}/interests`, { interest_ids: nextIds });
    await client.invalidateQueries({ queryKey: ["contact-interests", contact.id] });
    await client.invalidateQueries({ queryKey: ["contacts"] });
  }

  async function addInterest(interestId: string) {
    const current = (contactInterests.data ?? []).map((item) => item.id);
    if (current.includes(interestId)) return;
    await saveInterestIds([...current, interestId]);
  }

  async function removeInterest(interestId: string) {
    const current = (contactInterests.data ?? []).map((item) => item.id);
    await saveInterestIds(current.filter((id) => id !== interestId));
  }

  async function createAndAssignInterest() {
    const label = newInterestLabel.trim();
    if (!label) return;
    setCreatingInterest(true);
    try {
      const created = await api.post<InterestCategory>("/platform/interests", {
        label,
        slug: slugifyInterestLabel(label)
      });
      await addInterest(created.data.id);
      setNewInterestLabel("");
      await client.invalidateQueries({ queryKey: ["interests"] });
      toastStore.getState().show("تم إنشاء الاهتمام وإضافته.", "success");
    } catch {
      toastStore.getState().show("تعذر إنشاء الاهتمام.", "error");
    } finally {
      setCreatingInterest(false);
    }
  }

  const assigned = contactTags.data ?? [];
  const available = tags.filter(
    (tag) => tag.organization_id === contact.organization_id && !assigned.some((item) => item.id === tag.id)
  );
  const assignedInterests =
    contactInterests.data ??
    (contact.interest_ids ?? []).map((id, index) => ({
      id,
      slug: id,
      label: contact.interest_labels?.[index] ?? id,
      exclude_genders: [] as string[],
      include_genders: null,
      sort_order: index
    }));
  const availableInterests = interests.filter(
    (interest) => !assignedInterests.some((item) => item.id === interest.id)
  );
  const displayLabel = contactDisplayLabel(contact);

  return (
    <tr className={selected ? "contacts-row-selected" : undefined} onClick={onToggleSelect}>
      <td className="contacts-col-check" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" checked={selected} onChange={onToggleSelect} aria-label={`تحديد ${displayLabel}`} />
      </td>
      <td className="contacts-col-name" onClick={(e) => e.stopPropagation()}>
        <div className="contacts-name-cell">
          <span className="contacts-avatar">{contactInitials(contact.display_name, contact.external_address)}</span>
          <Link to={`/contacts/${contact.id}`} className="contacts-name-link">
            <strong>{displayLabel}</strong>
          </Link>
          {isDuplicate && <span className="contacts-duplicate-badge" title="رقم مكرر">مكرر</span>}
        </div>
      </td>
      {show("whatsapp_status") && (
        <td>
          <span className={`contacts-wa-status contacts-wa-status-${whatsappStatusTone(contact.whatsapp_status)}`}>
            {formatWhatsAppStatus(contact)}
          </span>
        </td>
      )}
      {show("lifecycle") && <td>{formatLifecycleStage(contact.lifecycle_stage)}</td>}
      {show("gender") && <td>{formatGenderLabel(contact.gender)}</td>}
      {show("phone") && (
        <td dir="ltr" className="contacts-phone-cell">
          {contact.external_address}
        </td>
      )}
      {show("region") && <td>{contact.region || "—"}</td>}
      {show("email") && <td dir="ltr">{contact.email || "—"}</td>}
      {show("organization") && <td>{organizationName}</td>}
      {show("channel") && <td>{channelName}</td>}
      {show("tags") && (
        <td onClick={(e) => e.stopPropagation()}>
          <div className="contacts-tags-cell" ref={tagRef}>
            {assigned.map((tag) => {
              const colors = tagChipColor(tag.name);
              return (
                <button
                  key={tag.id}
                  type="button"
                  className="contacts-tag-chip"
                  style={{ background: colors.bg, color: colors.text, borderColor: colors.border }}
                  onClick={() => void removeTag(tag.id)}
                  title="إزالة التصنيف"
                >
                  {tag.name} ×
                </button>
              );
            })}
            <button type="button" className="contacts-tag-add" onClick={() => setTagOpen((v) => !v)}>
              + تصنيف
            </button>
            {tagOpen && (
              <div className="contacts-tag-dropdown">
                {available.length === 0 && <p className="hint-text">لا توجد تصنيفات إضافية — أنشئ تصنيفاً جديداً.</p>}
                {available.map((tag) => (
                  <label key={tag.id} className="contacts-tag-dropdown-check">
                    <input type="checkbox" checked={false} onChange={() => void addTag(tag.id)} />
                    <span>{tag.name}</span>
                  </label>
                ))}
                <div className="contacts-inline-tag-create contacts-tag-dropdown-create">
                  <input
                    value={newTagName}
                    onChange={(event) => setNewTagName(event.target.value)}
                    placeholder="تصنيف جديد…"
                    onClick={(event) => event.stopPropagation()}
                  />
                  <button
                    type="button"
                    className="contacts-erp-btn"
                    disabled={creatingTag || !newTagName.trim()}
                    onClick={() => void createAndAssignTag()}
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </div>
        </td>
      )}
      {show("interests") && (
        <td onClick={(e) => e.stopPropagation()}>
          <div className="contacts-tags-cell" ref={interestRef}>
            {assignedInterests.map((interest) => (
              <button
                key={interest.id}
                type="button"
                className="contacts-tag-chip contacts-interest-chip contacts-tag-chip-active"
                onClick={() => void removeInterest(interest.id)}
                title="إزالة الاهتمام"
              >
                {interest.label} ×
              </button>
            ))}
            <button type="button" className="contacts-tag-add" onClick={() => setInterestOpen((v) => !v)}>
              + اهتمام
            </button>
            {interestOpen && (
              <div className="contacts-tag-dropdown">
                {availableInterests.length === 0 && <p className="hint-text">لا توجد اهتمامات إضافية — أنشئ اهتماماً جديداً.</p>}
                {availableInterests.map((interest) => (
                  <label key={interest.id} className="contacts-tag-dropdown-check">
                    <input type="checkbox" checked={false} onChange={() => void addInterest(interest.id)} />
                    <span>{interest.label}</span>
                  </label>
                ))}
                <div className="contacts-inline-tag-create contacts-tag-dropdown-create">
                  <input
                    value={newInterestLabel}
                    onChange={(event) => setNewInterestLabel(event.target.value)}
                    placeholder="اهتمام جديد…"
                    onClick={(event) => event.stopPropagation()}
                  />
                  <button
                    type="button"
                    className="contacts-erp-btn"
                    disabled={creatingInterest || !newInterestLabel.trim()}
                    onClick={() => void createAndAssignInterest()}
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </div>
        </td>
      )}
      {show("last_campaign") && (
        <td className="contacts-date-cell">
          {contact.last_campaign_at ? (
            <div className="contacts-name-cell">
              <strong title={contact.last_campaign_name ?? undefined}>
                {contact.last_campaign_name || "حملة"}
              </strong>
              <span className="hint-text">{formatContactDate(contact.last_campaign_at)}</span>
            </div>
          ) : (
            "—"
          )}
        </td>
      )}
      {show("marketing") && <td>{contact.marketing_opt_in === false ? "✗" : "✓"}</td>}
      {show("created_at") && <td className="contacts-date-cell">{formatContactDate(contact.created_at)}</td>}
      <td onClick={(e) => e.stopPropagation()}>
        <button type="button" className="contacts-erp-btn contacts-row-action" onClick={() => void onMessage()}>
          رسالة
        </button>
      </td>
    </tr>
  );
}
