import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, formatApiError } from "../lib/api";
import { approveAndStartCampaign } from "../lib/campaignHelpers";
import CampaignsDashboard from "../components/campaigns/CampaignsDashboard";
import type { CampaignRow } from "../components/campaigns/campaignAnalytics";
import { CIcon, type CampaignIconName } from "../components/campaigns/CampaignIcons";
import { formatDate, formatDateTime, formatNumber, statusLabel, STATUS_META } from "../components/campaigns/campaignUi";
import "../components/campaigns/campaignWizard.css";
import { useCurrentUser } from "../hooks/usePermissions";
import i18n from "../i18n";
import { type PreflightCheck } from "../lib/growthFeatures";
import {
  buildSendComponents,
  getTemplateHeaderInfo,
  HEADER_FORMAT_LABELS,
  HEADER_MEDIA_ACCEPT,
  type TemplateComponent
} from "../lib/templateMedia";
import { uploadFile, type UploadedFile } from "../lib/uploads";
import {
  CAMPAIGN_AUDIENCE_LIMIT,
  downloadContactsImportTemplate,
  formatContactDate,
  formatGenderLabel,
  formatLifecycleStage,
  formatWhatsAppStatus,
  LIFECYCLE_LABELS,
  tagChipColor,
  WHATSAPP_STATUS_LABELS,
  whatsappStatusTone,
  type Contact as ContactRow,
  type Tag
} from "../lib/contactHelpers";
import WhatsAppTemplatePreview from "../components/WhatsAppTemplatePreview";
import SearchableMultiFilter, { serializeMultiParam } from "../components/SearchableMultiFilter";
import ExcelDateMultiFilter from "../components/ExcelDateMultiFilter";
import { type InterestCategory } from "../lib/interestHelpers";
import { toastStore } from "../stores/toast";
import {
  CampaignRecipientsPanel,
  isActiveCampaignStatus,
  campaignReportNeedsRefresh,
  useCampaignActions,
  type CampaignReport
} from "../components/CampaignRecipientsPanel";

type Organization = { id: string; name: string };
type Channel = { id: string; name: string; type: string; organization_id: string };
type WhatsAppAccount = {
  id: string;
  channel_id: string;
  display_phone_number: string;
  verified_name: string | null;
  channel_name?: string | null;
};
type Template = {
  id: string;
  name: string;
  status: string;
  body_text: string | null;
  components: TemplateComponent[] | null;
  whatsapp_account_id: string;
  language?: string;
  category?: string;
};

type ExclusionKey =
  | "period"
  | "dnd"
  | "invalid"
  | "unreachable"
  | "risky"
  | "cold"
  | "previously_sent"
  | "sent_in_period"
  | "ineligible";

const PERIOD_EXCLUSION_KEYS: ExclusionKey[] = ["period", "sent_in_period"];
const META_EXCLUSION_KEYS: ExclusionKey[] = [
  "dnd",
  "invalid",
  "unreachable",
  "risky",
  "cold",
  "previously_sent",
  "ineligible"
];
const EXCLUSION_LABELS: Record<ExclusionKey, string> = {
  period: "الفترة",
  dnd: "عدم الإزعاج",
  invalid: "رقم غير صالح",
  unreachable: "غير قابل للوصول",
  risky: "محفوف بالمخاطر",
  cold: "بدون تفاعل سابق",
  previously_sent: "سبق إرسالهم",
  sent_in_period: "أُرسل لهم في الفترة",
  ineligible: "غير مؤهل"
};
const TEMPLATE_CATEGORY_LABELS: Record<string, string> = {
  marketing: "تسويقي",
  utility: "خدمي",
  authentication: "مصادقة"
};
const CAMPAIGN_MAX_RECIPIENTS = 10000;
const AUDIENCE_PAGE_SIZE = 50;
const WIZARD_STEPS = [
  { step: 1, title: "الجمهور", hint: "من سيستلم الحملة" },
  { step: 2, title: "الرسالة", hint: "القالب والمعاينة" },
  { step: 3, title: "المراجعة", hint: "الاستبعادات وفحص Meta" },
  { step: 4, title: "الإرسال", hint: "التوقيت والاعتماد" }
] as const;

function pageWindow(current: number, total: number): Array<number | "gap"> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = new Set([1, total, current - 1, current, current + 1]);
  const sorted = Array.from(pages).filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  const out: Array<number | "gap"> = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) out.push("gap");
    out.push(page);
  });
  return out;
}

function initials(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map((part) => part[0]).join("") || "؟").toUpperCase();
}

function localTimeZoneLabel() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = -new Date().getTimezoneOffset() / 60;
  const sign = offset >= 0 ? "+" : "−";
  return `${zone} (UTC${sign}${Math.abs(offset)})`;
}
type Contact = ContactRow;
type Segment = { id: string; name: string };
type CampaignPeriodGroup = {
  id: string;
  name: string;
  started_at: string | null;
  completed_at: string | null;
  status: string;
  sent_count: number;
  audience_match_count?: number;
  first_sent_at: string | null;
  last_sent_at: string | null;
};
type CampaignPreflight = {
  total: number;
  never_messaged: number;
  previously_sent?: number;
  never_sent?: number;
  never_sent_contact_ids?: string[];
  previously_sent_contact_ids?: string[];
  sent_in_period?: number;
  sent_in_period_contact_ids?: string[];
  kept_after_period_exclude_contact_ids?: string[];
  campaigns_in_period?: CampaignPeriodGroup[];
  exclude_sent_in_period?: boolean;
  selected_after_isolation?: number;
  only_never_sent?: boolean;
  window_open: number;
  window_closed: number;
  marketing_opt_in?: number;
  marketing_opt_out?: number;
  eligible_recipients?: number;
  eligible_contact_ids?: string[];
  invalid_phone?: number;
  reachable?: number;
  risky?: number;
  unreachable?: number;
  cold_audience?: number;
  warm_audience?: number;
  reachable_contact_ids?: string[];
  risky_contact_ids?: string[];
  unreachable_contact_ids?: string[];
  invalid_phone_contact_ids?: string[];
  marketing_opt_out_contact_ids?: string[];
  cold_audience_contact_ids?: string[];
  template_has_opt_out_button?: boolean;
  include_opt_out_option?: boolean;
  warnings: string[];
  messaging_tier_hint: string;
  quality_rating?: string | null;
  messaging_limit?: number | null;
  checks?: PreflightCheck[];
};

function buildLookbackRange(days: number, months: number, years: number) {
  if (days <= 0 && months <= 0 && years <= 0) {
    return { from: null as string | null, to: null as string | null };
  }
  const to = new Date();
  const from = new Date();
  if (years > 0) from.setFullYear(from.getFullYear() - years);
  if (months > 0) from.setMonth(from.getMonth() - months);
  if (days > 0) from.setDate(from.getDate() - days);
  const toIso = (value: Date) => {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  return { from: toIso(from), to: toIso(to) };
}

function parsePeriodCount(raw: string) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}
type CampaignListItem = {
  id: string;
  name: string;
  status: string;
  template_id: string;
  whatsapp_account_id: string;
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  archived_at: string | null;
  report: CampaignReport & { pending: number; queued: number; skipped: number };
};
type ArchiveFilter = "active" | "archived";
type CatalogProductOption = { id: string; name: string; image_url: string | null };
type TrackedLink = {
  id: string;
  name: string;
  slug: string;
  phone_number: string;
  prefill_message: string | null;
  campaign_id: string | null;
  click_count: number;
  track_url: string;
  wa_me_url: string;
};

type PageTab = "list" | "create" | "links";

function resolvePublicApiUrl(path: string) {
  if (path.startsWith("http")) return path;
  const base = api.defaults.baseURL ?? "http://localhost:8000/api/v1";
  const origin = base.replace(/\/api\/v1\/?$/, "");
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}

async function waitForCampaignReport(
  client: ReturnType<typeof useQueryClient>,
  campaignId: string
) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await client.refetchQueries({ queryKey: ["campaigns"] });
    await client.refetchQueries({ queryKey: ["campaign-report", campaignId] });
    const rows = client.getQueryData<CampaignListItem[]>(["campaigns"]);
    const item = rows?.find((row) => row.id === campaignId);
    if (item) {
      const sent = item.report.sent + item.report.delivered + item.report.read;
      if (sent > 0 || item.report.failed > 0) return;
      if (isActiveCampaignStatus(item.status)) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        continue;
      }
    }
    await new Promise((resolve) => window.setTimeout(resolve, 2000));
  }
}

export default function CampaignsPage() {
  const client = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const createRef = useRef<HTMLElement | null>(null);
  const {
    pauseCampaign,
    cancelCampaign,
    archiveCampaign,
    unarchiveCampaign,
    deleteDraftCampaign,
    startDraftCampaign
  } = useCampaignActions();

  const currentUser = useCurrentUser();
  const [activeTab, setActiveTab] = useState<PageTab>("list");
  const [createStep, setCreateStep] = useState<1 | 2 | 3 | 4>(1);
  const [archiveFilter] = useState<ArchiveFilter>("active");
  const reportCampaignId = searchParams.get("report");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [selectedContacts, setSelectedContacts] = useState<string[]>([]);
  const [excelAudienceIds, setExcelAudienceIds] = useState<string[]>([]);
  const [segmentAudienceIds, setSegmentAudienceIds] = useState<string[]>([]);
  const [importingAudience, setImportingAudience] = useState(false);
  const [loadingSegmentAudience, setLoadingSegmentAudience] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [audienceTagIds, setAudienceTagIds] = useState<string[]>([]);
  const [audienceWhatsappStatuses, setAudienceWhatsappStatuses] = useState<string[]>([]);
  const [audienceRegions, setAudienceRegions] = useState<string[]>([]);
  const [audienceSegmentFilterId, setAudienceSegmentFilterId] = useState("");
  const [audienceLastCampaignDates, setAudienceLastCampaignDates] = useState<string[]>([]);
  const [highlightCampaignId, setHighlightCampaignId] = useState<string | null>(null);
  const [campaignMediaOverride, setCampaignMediaOverride] = useState<UploadedFile | null>(null);
  const [uploadingCampaignMedia, setUploadingCampaignMedia] = useState(false);
  const [scheduledAtLocal, setScheduledAtLocal] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testingSend, setTestingSend] = useState(false);
  const [selectedSegmentId, setSelectedSegmentId] = useState("");
  const [audienceGenders, setAudienceGenders] = useState<string[]>([]);
  const [audienceOrganizationIds, setAudienceOrganizationIds] = useState<string[]>([]);
  const [audienceChannelIds, setAudienceChannelIds] = useState<string[]>([]);
  const [audienceInterestIds, setAudienceInterestIds] = useState<string[]>([]);
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [audienceLifecycleStages, setAudienceLifecycleStages] = useState<string[]>([]);
  const [preflight, setPreflight] = useState<CampaignPreflight | null>(null);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [includeOptOutOption, setIncludeOptOutOption] = useState(true);
  const [excludeUnreachable, setExcludeUnreachable] = useState(false);
  const [excludeRisky, setExcludeRisky] = useState(false);
  const [onlyNeverSent, setOnlyNeverSent] = useState(false);
  const [excludeSentInPeriod, setExcludeSentInPeriod] = useState(false);
  const [excludePeriodDays, setExcludePeriodDays] = useState("");
  const [excludePeriodMonths, setExcludePeriodMonths] = useState("");
  const [excludePeriodYears, setExcludePeriodYears] = useState("");
  const [excludeCampaignIds, setExcludeCampaignIds] = useState<string[]>([]);
  const [autoDndApplied, setAutoDndApplied] = useState(false);
  const [autoDndExcludedCount, setAutoDndExcludedCount] = useState(0);
  const [linkName, setLinkName] = useState("");
  const [linkMessage, setLinkMessage] = useState("");
  const [linkCampaignId, setLinkCampaignId] = useState("");
  const [exclusionLog, setExclusionLog] = useState<Partial<Record<ExclusionKey, string[]>>>({});
  const [preflightAt, setPreflightAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [templateSearch, setTemplateSearch] = useState("");
  const [templateCategory, setTemplateCategory] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("");
  const [mediaSource, setMediaSource] = useState<"catalog" | "upload">("catalog");
  const [audiencePage, setAudiencePage] = useState(1);
  const [showAllSegments, setShowAllSegments] = useState(false);
  const [sendMode, setSendMode] = useState<"now" | "schedule">("now");
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState("");
  const [testQuery, setTestQuery] = useState("");
  const [testContactId, setTestContactId] = useState<string | null>(null);
  const [testSuggestOpen, setTestSuggestOpen] = useState(false);

  const organizations = useQuery({ queryKey: ["organizations"], queryFn: async () => (await api.get<Organization[]>("/organizations")).data });
  const channels = useQuery({ queryKey: ["channels"], queryFn: async () => (await api.get<Channel[]>("/channels")).data });
  const accounts = useQuery({ queryKey: ["whatsapp-accounts"], queryFn: async () => (await api.get<WhatsAppAccount[]>("/whatsapp/accounts")).data });
  const templates = useQuery({ queryKey: ["templates"], queryFn: async () => (await api.get<Template[]>("/templates")).data });
  const audienceChannelId = useMemo(() => {
    const account = (accounts.data ?? []).find((item) => item.id === accountId);
    return account?.channel_id || channelId || "";
  }, [accounts.data, accountId, channelId]);
  const contacts = useQuery({
    queryKey: [
      "contacts",
      "campaign-audience",
      organizationId,
      audienceChannelId,
      audienceOrganizationIds,
      audienceChannelIds,
      excelAudienceIds,
      audienceTagIds,
      audienceWhatsappStatuses,
      audienceRegions,
      audienceSegmentFilterId,
      audienceInterestIds,
      audienceLifecycleStages
    ],
    queryFn: async () => {
      const base: Record<string, string | number> = { limit: CAMPAIGN_AUDIENCE_LIMIT };
      const orgIds = audienceOrganizationIds.length
        ? audienceOrganizationIds
        : organizationId
          ? [organizationId]
          : [];
      const channelIds = audienceChannelIds.length
        ? audienceChannelIds
        : audienceChannelId
          ? [audienceChannelId]
          : [];
      if (orgIds.length === 1) base.organization_id = orgIds[0];
      if (orgIds.length > 1) base.organization_ids = serializeMultiParam(orgIds);
      if (channelIds.length === 1) base.channel_id = channelIds[0];
      if (channelIds.length > 1) base.channel_ids = serializeMultiParam(channelIds);
      if (audienceTagIds.length === 1) base.tag_id = audienceTagIds[0];
      if (audienceTagIds.length > 1) base.tag_ids = serializeMultiParam(audienceTagIds);
      if (audienceWhatsappStatuses.length === 1) base.whatsapp_status = audienceWhatsappStatuses[0];
      if (audienceWhatsappStatuses.length > 1) base.whatsapp_statuses = serializeMultiParam(audienceWhatsappStatuses);
      if (audienceRegions.length === 1) base.region = audienceRegions[0];
      if (audienceRegions.length > 1) base.regions = serializeMultiParam(audienceRegions);
      if (audienceInterestIds.length === 1) base.interest_id = audienceInterestIds[0];
      if (audienceInterestIds.length > 1) base.interest_ids = serializeMultiParam(audienceInterestIds);
      if (audienceLifecycleStages.length === 1) base.lifecycle_stage = audienceLifecycleStages[0];
      if (audienceLifecycleStages.length > 1) base.lifecycle_stages = serializeMultiParam(audienceLifecycleStages);
      if (audienceSegmentFilterId) base.segment_id = audienceSegmentFilterId;
      const libraryRows = (await api.get<Contact[]>("/contacts", { params: base })).data;
      if (!excelAudienceIds.length) return libraryRows;

      const chunkSize = 80;
      const seen = new Set(libraryRows.map((item) => item.id));
      const merged = [...libraryRows];
      for (let index = 0; index < excelAudienceIds.length; index += chunkSize) {
        const chunk = excelAudienceIds.slice(index, index + chunkSize);
        const batch = (
          await api.get<Contact[]>("/contacts", {
            params: {
              organization_id: organizationId,
              channel_id: audienceChannelId || undefined,
              ids: chunk.join(","),
              limit: chunk.length
            }
          })
        ).data;
        for (const item of batch) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          merged.push(item);
        }
      }
      return merged;
    },
    enabled: Boolean(organizationId)
  });
  const contactRegions = useQuery({
    queryKey: ["contact-regions", organizationId, audienceChannelId],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (organizationId) params.organization_id = organizationId;
      if (audienceChannelId) params.channel_id = audienceChannelId;
      return (await api.get<Array<{ region: string; count: number }>>("/contacts/regions", { params })).data;
    },
    enabled: Boolean(organizationId)
  });
  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: async () => (await api.get<Tag[]>("/inbox-tools/tags")).data
  });
  const segments = useQuery({
    queryKey: ["segments"],
    queryFn: async () => (await api.get<Segment[]>("/platform/segments")).data
  });
  const interests = useQuery({
    queryKey: ["interests"],
    queryFn: async () => (await api.get<InterestCategory[]>("/platform/interests")).data
  });

  const campaigns = useQuery({
    queryKey: ["campaigns", archiveFilter],
    queryFn: async () => {
      const params = archiveFilter === "archived" ? { archived_only: true } : {};
      return (await api.get<CampaignListItem[]>("/campaigns", { params })).data;
    },
    enabled: activeTab === "list",
    refetchInterval: (query) => {
      const rows = query.state.data ?? [];
      if (rows.some((item) => isActiveCampaignStatus(item.status))) return 3000;
      if (rows.some((item) => campaignReportNeedsRefresh({
        status: item.status,
        completed_at: item.completed_at,
        total: item.report.total,
        sent: item.report.sent,
        delivered: item.report.delivered,
        read: item.report.read,
        failed: item.report.failed
      }))) return 3000;
      return false;
    }
  });
  const trackedLinks = useQuery({
    queryKey: ["tracked-links"],
    queryFn: async () => (await api.get<TrackedLink[]>("/tracking/links")).data,
    retry: 1,
    staleTime: 60_000
  });
  const catalogProducts = useQuery({
    queryKey: ["catalog-campaign"],
    queryFn: async () => (await api.get<CatalogProductOption[]>("/catalog")).data
  });

  const channelFilterOptions = useMemo(
    () =>
      (accounts.data ?? []).map((item) => ({
        id: item.id,
        label: [item.verified_name || item.channel_name, item.display_phone_number].filter(Boolean).join(" · ")
      })),
    [accounts.data]
  );

  const reportCampaign = useQuery({
    queryKey: ["campaign-report", reportCampaignId],
    queryFn: async () => (await api.get<CampaignReport>(`/campaigns/${reportCampaignId}/report`)).data,
    enabled: Boolean(reportCampaignId),
    refetchInterval: 5000
  });
  const reportCampaignDetails = useQuery({
    queryKey: ["campaigns", "analytics", "details", reportCampaignId],
    queryFn: async () =>
      (await api.get<CampaignRow>(`/campaign-analytics/campaigns/${reportCampaignId}`)).data,
    enabled: Boolean(reportCampaignId)
  });

  function openReport(id: string | null) {
    const next = new URLSearchParams(searchParams);
    if (id) next.set("report", id);
    else next.delete("report");
    setSearchParams(next);
  }

  function duplicateCampaign(row: CampaignRow) {
    const template = approvedTemplates.find((item) => item.id === row.template_id);
    const templateUsable = Boolean(template && template.whatsapp_account_id === row.whatsapp_account_id);
    setName(`${row.name} - نسخة`);
    setOrganizationId(row.organization_id);
    setAccountId(row.whatsapp_account_id);
    setTemplateId(templateUsable ? row.template_id : "");
    setIncludeOptOutOption(row.include_opt_out_option);
    setSelectedContacts([]);
    setExcelAudienceIds([]);
    setSegmentAudienceIds([]);
    setScheduledAtLocal("");
    setScheduleDate("");
    setScheduleTime("");
    setSendMode("now");
    setExclusionLog({});
    setCampaignMediaOverride(null);
    setPreflight(null);
    setCreateStep(1);
    setActiveTab("create");
    toastStore.getState().show(
      i18n.t(templateUsable ? "campaignsUi.actions.duplicateDone" : "campaignsUi.actions.duplicateTemplateMissing"),
      templateUsable ? "success" : "error"
    );
  }

  useEffect(() => {
    if (searchParams.get("action") === "create") {
      setActiveTab("create");
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const orgs = organizations.data ?? [];
    if (!organizationId && orgs.length === 1) {
      setOrganizationId(orgs[0].id);
    }
  }, [organizations.data, organizationId]);

  const organizationTags = useMemo(
    () =>
      (tags.data ?? []).filter((tag) => !organizationId || tag.organization_id === organizationId),
    [tags.data, organizationId]
  );
  const availableRegions = useMemo(
    () => (contactRegions.data ?? []).map((item) => item.region),
    [contactRegions.data]
  );
  const regionCountByName = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of contactRegions.data ?? []) map.set(item.region, item.count);
    return map;
  }, [contactRegions.data]);

  useEffect(() => {
    const idsParam = searchParams.get("contact_ids");
    if (!idsParam) return;
    const ids = idsParam.split(",").map((item) => item.trim()).filter(Boolean);
    if (ids.length > 0) {
      setSelectedContacts(ids);
      setActiveTab("create");
    }
  }, [searchParams]);

  const orgChannels = (channels.data ?? []).filter((item) => !organizationId || item.organization_id === organizationId);
  const approvedTemplates = (templates.data ?? []).filter((item) => item.status === "approved");
  const accountTemplates = useMemo(
    () => approvedTemplates.filter((item) => !accountId || item.whatsapp_account_id === accountId),
    [approvedTemplates, accountId]
  );
  const selectedTemplate = useMemo(
    () => accountTemplates.find((item) => item.id === templateId) ?? null,
    [accountTemplates, templateId]
  );
  const templateHeader = useMemo(
    () => getTemplateHeaderInfo(selectedTemplate?.components),
    [selectedTemplate]
  );
  const selectedAccount = useMemo(
    () => (accounts.data ?? []).find((item) => item.id === accountId) ?? null,
    [accounts.data, accountId]
  );
  const selectedAccountChannelId = selectedAccount?.channel_id ?? "";
  const excelImportChannelId = channelId || selectedAccountChannelId;
  const canImportExcel = Boolean(organizationId && excelImportChannelId);

  useEffect(() => {
    if (!organizationId || channelId) return;
    if (orgChannels.length === 1) {
      setChannelId(orgChannels[0].id);
    }
  }, [organizationId, channelId, orgChannels]);

  useEffect(() => {
    if (!accountId || !selectedAccountChannelId) return;
    if (channelId === selectedAccountChannelId) return;
    setChannelId(selectedAccountChannelId);
  }, [accountId, selectedAccountChannelId, channelId]);

  const contactById = useMemo(
    () => new Map((contacts.data ?? []).map((item) => [item.id, item])),
    [contacts.data]
  );
  const excelIdSet = useMemo(() => new Set(excelAudienceIds), [excelAudienceIds]);
  const segmentIdSet = useMemo(() => new Set(segmentAudienceIds), [segmentAudienceIds]);
  const lastCampaignDates = useMemo(() => {
    const keys = new Set<string>();
    for (const item of contacts.data ?? []) {
      if (!item.last_campaign_at) continue;
      keys.add(item.last_campaign_at.slice(0, 10));
    }
    return Array.from(keys).sort((a, b) => b.localeCompare(a));
  }, [contacts.data]);

  const channelScopedSelectedContacts = useMemo(() => {
    return selectedContacts.filter((id) => {
      if (!selectedAccountChannelId) return true;
      const contact = contactById.get(id);
      if (!contact) return true;
      return contact.channel_id === selectedAccountChannelId;
    });
  }, [selectedContacts, selectedAccountChannelId, contactById]);
  const selectedContactIdSet = useMemo(
    () => new Set(channelScopedSelectedContacts),
    [channelScopedSelectedContacts]
  );
  const filteredContacts = useMemo(() => {
    const term = contactSearch.trim().toLowerCase();
    return (contacts.data ?? []).filter((item) => {
      if (showSelectedOnly && !selectedContactIdSet.has(item.id)) return false;
      if (selectedAccountChannelId && item.channel_id !== selectedAccountChannelId) return false;
      if (audienceOrganizationIds.length > 0 && !audienceOrganizationIds.includes(item.organization_id)) return false;
      if (audienceChannelIds.length > 0 && !audienceChannelIds.includes(item.channel_id)) return false;
      if (audienceRegions.length > 0 && !audienceRegions.includes(item.region || "")) return false;
      if (audienceGenders.length > 0 && !audienceGenders.includes(item.gender || "unknown")) return false;
      if (audienceLastCampaignDates.length > 0) {
        const dateKey = item.last_campaign_at?.slice(0, 10) ?? "";
        if (!audienceLastCampaignDates.includes(dateKey)) return false;
      }
      if (term) {
        const hay = [
          item.display_name ?? "",
          item.external_address,
          item.region ?? "",
          formatGenderLabel(item.gender),
          ...(item.tag_labels ?? []),
          ...(item.interest_labels ?? []),
          formatWhatsAppStatus(item),
          formatLifecycleStage(item.lifecycle_stage),
          item.last_campaign_at ? formatContactDate(item.last_campaign_at) : ""
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [
    contacts.data,
    selectedAccountChannelId,
    contactSearch,
    audienceOrganizationIds,
    audienceChannelIds,
    audienceRegions,
    audienceGenders,
    audienceLastCampaignDates,
    showSelectedOnly,
    selectedContactIdSet
  ]);
  const hiddenSelectedCount = selectedContacts.length - channelScopedSelectedContacts.length;
  const visibleSelectedCount = filteredContacts.filter((item) =>
    selectedContactIdSet.has(item.id)
  ).length;
  const excelSelectedCount = channelScopedSelectedContacts.filter((id) => excelIdSet.has(id)).length;
  const segmentSelectedCount = channelScopedSelectedContacts.filter((id) => segmentIdSet.has(id)).length;
  const manualSelectedCount = channelScopedSelectedContacts.filter(
    (id) => !excelIdSet.has(id) && !segmentIdSet.has(id)
  ).length;

  useEffect(() => {
    if (!accountId) return;
    const account = (accounts.data ?? []).find((item) => item.id === accountId);
    if (account?.channel_id) setChannelId(account.channel_id);
    if (templateId) {
      const template = approvedTemplates.find((item) => item.id === templateId);
      if (template && template.whatsapp_account_id !== accountId) {
        setTemplateId("");
        setCampaignMediaOverride(null);
      }
    }
  }, [accountId, accounts.data, approvedTemplates, templateId]);

  useEffect(() => {
    if (!selectedAccountChannelId) return;
    setSelectedContacts((current) => {
      const pruned = current.filter((id) => {
        const contact = contactById.get(id);
        if (!contact) return true;
        return contact.channel_id === selectedAccountChannelId;
      });
      return pruned.length === current.length ? current : pruned;
    });
  }, [selectedAccountChannelId, contactById]);

  const excludeLookback = useMemo(
    () =>
      buildLookbackRange(
        parsePeriodCount(excludePeriodDays),
        parsePeriodCount(excludePeriodMonths),
        parsePeriodCount(excludePeriodYears)
      ),
    [excludePeriodDays, excludePeriodMonths, excludePeriodYears]
  );
  const excludePeriodActive = Boolean(
    excludeLookback.from || excludeCampaignIds.length > 0 || excludeSentInPeriod
  );

  /** Count that will actually be sent after Meta/compliance filters (matches create button). */
  const sendableAudienceCount = useMemo(() => {
    if (!preflight || !channelScopedSelectedContacts.length) {
      return channelScopedSelectedContacts.length;
    }
    if (Array.isArray(preflight.eligible_contact_ids)) {
      const eligible = new Set(preflight.eligible_contact_ids);
      return channelScopedSelectedContacts.filter((id) => eligible.has(id)).length;
    }
    return preflight.eligible_recipients ?? channelScopedSelectedContacts.length;
  }, [preflight, channelScopedSelectedContacts]);

  const autoExcludedBeforeSend = Math.max(
    0,
    channelScopedSelectedContacts.length - sendableAudienceCount
  );

  async function runAudiencePreflight(options?: { silent?: boolean }) {
    if (!templateId || !channelScopedSelectedContacts.length) {
      setPreflight(null);
      if (!options?.silent) {
        toastStore.getState().show(
          !templateId ? "اختر القالب المعتمد أولاً ثم افحص الجمهور." : "حدّد جمهور الحملة أولاً.",
          "error"
        );
      }
      return null;
    }
    setPreflightBusy(true);
    try {
      const res = await api.post("/campaigns/preflight", {
        template_id: templateId,
        contact_ids: channelScopedSelectedContacts,
        whatsapp_account_id: accountId || null,
        include_opt_out_option: includeOptOutOption,
        exclude_unreachable: false,
        exclude_risky: false,
        only_never_sent: false,
        exclude_sent_in_period: excludePeriodActive,
        exclude_sent_from: excludeLookback.from ? `${excludeLookback.from}T00:00:00` : null,
        exclude_sent_to: excludeLookback.to ? `${excludeLookback.to}T23:59:59` : null,
        exclude_campaign_ids: excludeCampaignIds
      });
      const data = res.data as CampaignPreflight;
      setPreflight(data);
      setPreflightAt(Date.now());

      // Period lookback: remove matching contacts so Meta check + campaign table
      // both follow the reduced audience (same cascade as final send count).
      const periodIds =
        excludeLookback.from || excludeSentInPeriod
          ? (data.sent_in_period_contact_ids ?? []).filter((id) =>
              channelScopedSelectedContacts.includes(id)
            )
          : [];
      if (periodIds.length) {
        const remove = new Set(periodIds);
        setSelectedContacts((current) => current.filter((id) => !remove.has(id)));
        logExclusion("period", periodIds);
        setExcludeSentInPeriod(true);
        toastStore.getState().show(
          `تم استبعاد ${periodIds.length.toLocaleString("ar")} بسبب الفترة السابقة — يتحدّث فحص Meta والحملات تلقائياً.`,
          "success"
        );
      }

      const dndIds = (data.marketing_opt_out_contact_ids ?? []).filter(
        (id) => channelScopedSelectedContacts.includes(id) && !periodIds.includes(id)
      );
      if (dndIds.length) {
        const remove = new Set(dndIds);
        setSelectedContacts((current) => current.filter((id) => !remove.has(id)));
        logExclusion("dnd", dndIds);
        setAutoDndApplied(true);
        setAutoDndExcludedCount(dndIds.length);
        toastStore.getState().show(
          `تم استبعاد ${dndIds.length.toLocaleString("ar")} بسبب عدم الإزعاج تلقائياً.`,
          "success"
        );
      } else if (!data.marketing_opt_out) {
        setAutoDndApplied(false);
        setAutoDndExcludedCount(0);
      }
      if (!options?.silent) {
        const checkedTotal = data.selected_after_isolation ?? data.total;
        toastStore.getState().show(
          `نتيجة الفحص: ${data.eligible_recipients ?? 0} مؤهل للإرسال من ${checkedTotal}.`,
          "success"
        );
      }
      return data;
    } catch {
      setPreflight(null);
      if (!options?.silent) {
        toastStore.getState().show("تعذر فحص الجمهور. حاول مرة أخرى.", "error");
      }
      return null;
    } finally {
      setPreflightBusy(false);
    }
  }

  useEffect(() => {
    if (!templateId || !channelScopedSelectedContacts.length) {
      setPreflight(null);
      return;
    }
    void runAudiencePreflight({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- manual re-check via button; auto on audience/filter changes
  }, [
    templateId,
    channelScopedSelectedContacts,
    accountId,
    includeOptOutOption,
    excludePeriodActive,
    excludeLookback.from,
    excludeLookback.to,
    excludeCampaignIds
  ]);

  function logExclusion(key: ExclusionKey, ids: string[]) {
    if (!ids.length) return;
    setExclusionLog((current) => ({
      ...current,
      [key]: Array.from(new Set([...(current[key] ?? []), ...ids]))
    }));
  }

  function restoreExclusion(key: ExclusionKey) {
    const ids = exclusionLog[key] ?? [];
    setExclusionLog((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    if (key === "unreachable" || key === "invalid") {
      const other: ExclusionKey = key === "unreachable" ? "invalid" : "unreachable";
      if (!(exclusionLog[other]?.length)) setExcludeUnreachable(false);
    }
    if (key === "risky") setExcludeRisky(false);
    if (key === "previously_sent") setOnlyNeverSent(false);
    if (!ids.length) return;
    setSelectedContacts((current) => mergeContactIds(current, ids));
    toastStore.getState().show(`تمت إعادة ${ids.length.toLocaleString("ar")} (${EXCLUSION_LABELS[key]}) إلى الجمهور.`, "success");
  }

  function onOrganizationChange(value: string) {
    setOrganizationId(value);
    setChannelId("");
    setExclusionLog({});
    setSelectedContacts([]);
    setExcelAudienceIds([]);
    setSegmentAudienceIds([]);
    setAudienceTagIds([]);
    setAudienceRegions([]);
    setPreflight(null);
  }

  function mergeContactIds(current: string[], incoming: string[]) {
    return Array.from(new Set([...current, ...incoming]));
  }

  function clearExcelAudienceSource() {
    if (!excelAudienceIds.length) return;
    const remove = new Set(excelAudienceIds);
    setSelectedContacts((current) => current.filter((id) => !remove.has(id)));
    setExcelAudienceIds([]);
    toastStore.getState().show("تم إزالة أرقام Excel من جمهور الحملة.", "success");
  }

  function clearSegmentAudienceSource() {
    if (!segmentAudienceIds.length) return;
    const remove = new Set(segmentAudienceIds);
    setSelectedContacts((current) => current.filter((id) => !remove.has(id)));
    setSegmentAudienceIds([]);
    toastStore.getState().show("تم إزالة الشريحة من جمهور الحملة.", "success");
  }

  function restoreExcelAudience() {
    if (!excelAudienceIds.length) return;
    setSelectedContacts((current) => mergeContactIds(current, excelAudienceIds));
    toastStore.getState().show(`تمت إعادة دمج أرقام Excel (${excelAudienceIds.length}).`, "success");
  }

  function clearAllAudience() {
    setSelectedContacts([]);
    setExcelAudienceIds([]);
    setSegmentAudienceIds([]);
    setShowSelectedOnly(false);
    setPreflight(null);
    setExclusionLog({});
    toastStore.getState().show("تم مسح جمهور الحملة.", "success");
  }

  function removeContactsFromSelection(ids: string[], label: string, key?: ExclusionKey) {
    if (!ids.length) {
      toastStore.getState().show(`لا يوجد ${label} ضمن التحديد الحالي.`, "error");
      return;
    }
    if (key) logExclusion(key, ids);
    const remove = new Set(ids);
    setSelectedContacts((current) => {
      const next = current.filter((id) => !remove.has(id));
      toastStore.getState().show(`تم استبعاد ${ids.length} (${label}) — تبقّى ${next.length}.`, "success");
      return next;
    });
  }

  function applyEligibleAudienceOnly(options?: { silent?: boolean }) {
    const ids = (preflight?.eligible_contact_ids ?? []).filter((id) =>
      channelScopedSelectedContacts.includes(id)
    );
    if (!ids.length) {
      // Client-side fallback: keep only accepts / reachable from current selection
      const fallback = channelScopedSelectedContacts.filter((id) => {
        const contact = contactById.get(id);
        if (!contact) return false;
        if (contact.marketing_opt_in === false) return false;
        if (contact.whatsapp_status === "invalid" || contact.whatsapp_status === "unreachable") return false;
        return true;
      });
      if (!fallback.length) {
        if (!options?.silent) {
          toastStore.getState().show("لا يوجد عملاء مؤهلون بعد الفحص.", "error");
        }
        setSelectedContacts([]);
        return;
      }
      const removed = channelScopedSelectedContacts.length - fallback.length;
      const keptFallback = new Set(fallback);
      logExclusion("ineligible", channelScopedSelectedContacts.filter((id) => !keptFallback.has(id)));
      setSelectedContacts(fallback);
      if (!options?.silent) {
        toastStore.getState().show(`تم الإبقاء على ${fallback.length} عميلاً مؤهلاً فقط.`, "success");
      } else if (removed > 0) {
        toastStore.getState().show(
          `تم استبعاد ${removed} تلقائياً قبل الإرسال (عدم إزعاج / غير مؤهل) — تبقّى ${fallback.length}.`,
          "success"
        );
      }
      return;
    }
    const removed = channelScopedSelectedContacts.length - ids.length;
    const kept = new Set(ids);
    logExclusion("ineligible", channelScopedSelectedContacts.filter((id) => !kept.has(id)));
    setSelectedContacts(ids);
    if (!options?.silent) {
      toastStore.getState().show(`تم الإبقاء على ${ids.length} عميلاً مؤهلاً فقط (بعد فحص الأرقام).`, "success");
    } else if (removed > 0) {
      toastStore.getState().show(
        `تم استبعاد ${removed} تلقائياً قبل الإرسال (عدم إزعاج / غير مؤهل) — تبقّى ${ids.length}.`,
        "success"
      );
    }
  }

  function goToStep(target: 1 | 2 | 3 | 4) {
    if (createStep === 3 && target > 3 && preflight) {
      // Align selection with who create() will actually send (DND always filtered).
      applyEligibleAudienceOnly({ silent: true });
    }
    setCreateStep(target);
  }

  function goWizardNext() {
    if (createStep < 4) goToStep((createStep + 1) as 1 | 2 | 3 | 4);
  }

  async function importAudience(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const importChannelId = channelId || selectedAccountChannelId;
    if (!organizationId || !importChannelId) {
      toastStore.getState().show("اختر الفرع وحساب WhatsApp (أو القناة) قبل رفع الملف.", "error");
      return;
    }
    const fileInput = formEl.querySelector('input[name="file"]') as HTMLInputElement | null;
    if (!fileInput?.files?.length) {
      toastStore.getState().show("اختر ملف Excel أو CSV أولاً.", "error");
      return;
    }
    const form = new FormData(formEl);
    form.set("organization_id", organizationId);
    form.set("channel_id", importChannelId);
    setImportingAudience(true);
    try {
      // Do not set Content-Type manually — browser must include multipart boundary.
      const result = await api.post<{
        contact_ids?: string[];
        created: number;
        existing: number;
        skipped?: number;
        invalid?: number;
      }>("/campaigns/import-audience", form, {
        timeout: 300000
      });
      const ids: string[] = result.data.contact_ids ?? [];
      setExcelAudienceIds((current) => mergeContactIds(current, ids));
      setSelectedContacts((current) => mergeContactIds(current, ids));
      setExcludeUnreachable(true);
      setContactSearch("");
      setPreflight(null);
      const skipped = result.data.skipped ?? 0;
      const invalid = result.data.invalid ?? 0;
      if (!ids.length) {
        toastStore.getState().show("لم يُعثر على أرقام صالحة في الملف.", "error");
      } else {
        toastStore.getState().show(
          `تم دمج ${ids.length} رقم من Excel مع جمهور الحملة. يمكنك إضافة شريحة أو جهات اتصال ثم الاستثناء.`,
          "success"
        );
      }
      if (invalid || skipped) {
        toastStore.getState().show(
          `الاستيراد: ${result.data.created} جديد، ${result.data.existing} موجود${invalid ? `، ${invalid} رقم غير صالح` : ""}${skipped ? `، ${skipped} فارغ` : ""}.`,
          invalid ? "error" : "success"
        );
      }
      await client.invalidateQueries({ queryKey: ["contacts"] });
      formEl.reset();
    } catch (error) {
      toastStore.getState().show(formatApiError(error, "تعذر استيراد ملف العملاء. استخدم Excel (.xlsx) أو CSV."), "error");
    } finally {
      setImportingAudience(false);
    }
  }

  async function createFollowUp(campaignId: string, followUpType: "not_delivered" | "not_read" | "failed") {
    setActionBusyId(campaignId);
    const requestOptions = { skipGlobalErrorToast: true } as const;
    try {
      const response = await api.post(
        `/campaigns/${campaignId}/follow-up`,
        { follow_up_type: followUpType },
        requestOptions
      );
      const followUpId = response.data.id as string;
      setHighlightCampaignId(followUpId);
      setActiveTab("list");
      try {
        await approveAndStartCampaign(followUpId, requestOptions);
        await waitForCampaignReport(client, followUpId);
        toastStore.getState().show("تم بدء حملة المتابعة — تظهر النتيجة في الجدول.", "success");
      } catch (startError) {
        toastStore.getState().show(
          formatApiError(
            startError,
            "تم إنشاء مسودة المتابعة — اضغط «اعتماد وإرسال» في الجدول أو اطلب اعتمادًا من المدير."
          ),
          "error"
        );
      }
      await client.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (error) {
      toastStore.getState().show(
        formatApiError(error, "تعذر إنشاء المتابعة. فعّل «حملات متابعة» من Developer → ميزات Watesly."),
        "error"
      );
    } finally {
      setActionBusyId(null);
    }
  }

  async function handlePause(campaignId: string) {
    setActionBusyId(campaignId);
    await pauseCampaign(campaignId);
    setActionBusyId(null);
  }

  async function handleCancel(campaignId: string) {
    setActionBusyId(campaignId);
    await cancelCampaign(campaignId);
    setActionBusyId(null);
  }

  async function handleArchive(campaignId: string) {
    setActionBusyId(campaignId);
    await archiveCampaign(campaignId);
    setActionBusyId(null);
  }

  async function handleUnarchive(campaignId: string) {
    setActionBusyId(campaignId);
    await unarchiveCampaign(campaignId);
    setActionBusyId(null);
  }

  async function handleDeleteDraft(campaignId: string) {
    setActionBusyId(campaignId);
    await deleteDraftCampaign(campaignId);
    setActionBusyId(null);
  }

  async function loadSegmentAudience(mode: "merge" | "replace" = "merge") {
    if (!selectedSegmentId) return;
    setLoadingSegmentAudience(true);
    try {
      const params: Record<string, string> = {};
      if (selectedAccountChannelId) params.channel_id = selectedAccountChannelId;
      const result = await api.get<{ id: string }[]>(
        `/platform/segments/${selectedSegmentId}/contacts`,
        { params }
      );
      const ids = result.data.map((item) => item.id);
      if (mode === "replace") {
        setSelectedContacts(ids);
        setExcelAudienceIds([]);
        setSegmentAudienceIds(ids);
        toastStore.getState().show(`تم استبدال الجمهور بالشريحة (${ids.length}).`, "success");
      } else {
        setSegmentAudienceIds((current) => mergeContactIds(current, ids));
        setSelectedContacts((current) => mergeContactIds(current, ids));
        toastStore.getState().show(`تم دمج ${ids.length} عميل من الشريحة مع الجمهور.`, "success");
      }
      setPreflight(null);
    } catch {
      toastStore.getState().show("تعذر تحميل الشريحة.", "error");
    } finally {
      setLoadingSegmentAudience(false);
    }
  }

  async function onCampaignMediaChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setUploadingCampaignMedia(true);
    try {
      const uploaded = await uploadFile(file);
      setCampaignMediaOverride(uploaded);
      toastStore.getState().show("تم رفع ملف الحملة.", "success");
    } catch {
      toastStore.getState().show("تعذر رفع الملف.", "error");
      input.value = "";
    } finally {
      setUploadingCampaignMedia(false);
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!organizationId) {
      toastStore.getState().show("اختر الفرع أولاً.", "error");
      return;
    }
    if (!accountId || !templateId) {
      toastStore.getState().show("اختر حساب WhatsApp والقالب المعتمد.", "error");
      return;
    }
    if (!channelScopedSelectedContacts.length) {
      toastStore.getState().show("اختر جمهور الحملة (Excel أو شريحة أو جهات اتصال).", "error");
      return;
    }
    if (!name.trim()) {
      toastStore.getState().show("أدخل اسم الحملة في الخطوة الأولى.", "error");
      return;
    }
    if (sendMode === "schedule" && !scheduledAtLocal) {
      toastStore.getState().show("اختر تاريخ ووقت الجدولة، أو اختر «إرسال الآن».", "error");
      return;
    }
    if (templateHeader && !templateHeader.mediaUrl && !campaignMediaOverride) {
      toastStore.getState().show("القالب يتطلب وسائط في الرأس — ارفع صورة أو فيديو أو PDF.", "error");
      return;
    }
    const requestOptions = { skipGlobalErrorToast: true } as const;
    try {
      const templateParameters = buildSendComponents(selectedTemplate?.components, campaignMediaOverride
        ? { mediaUrl: campaignMediaOverride.public_url, filename: campaignMediaOverride.filename }
        : undefined);
      const recipientIds = channelScopedSelectedContacts;
      const scheduledAtIso = scheduledAtLocal
        ? new Date(scheduledAtLocal).toISOString()
        : null;
      if (scheduledAtIso && Number.isNaN(Date.parse(scheduledAtIso))) {
        toastStore.getState().show("وقت الجدولة غير صالح.", "error");
        return;
      }
      if (scheduledAtIso && Date.parse(scheduledAtIso) <= Date.now()) {
        toastStore.getState().show("اختر وقتاً في المستقبل للجدولة، أو اترك الحقل فارغاً للإرسال الفوري.", "error");
        return;
      }
      const response = await api.post("/campaigns", {
        organization_id: organizationId,
        whatsapp_account_id: accountId,
        template_id: templateId,
        name,
        scheduled_at: scheduledAtIso,
        include_opt_out_option: includeOptOutOption,
        exclude_marketing_opt_out: true,
        exclude_unreachable: excludeUnreachable,
        exclude_risky: excludeRisky,
        only_never_sent: onlyNeverSent,
        exclude_sent_in_period: excludePeriodActive,
        exclude_sent_from: excludeLookback.from ? `${excludeLookback.from}T00:00:00` : null,
        exclude_sent_to: excludeLookback.to ? `${excludeLookback.to}T23:59:59` : null,
        exclude_campaign_ids: excludeCampaignIds,
        recipients: recipientIds.map((contact_id) => ({
          contact_id,
          template_parameters: templateParameters
        }))
      }, requestOptions);
      const campaignId = response.data.id as string;
      await approveAndStartCampaign(campaignId, requestOptions);
      setName("");
      setSelectedContacts([]);
      setExcelAudienceIds([]);
      setSegmentAudienceIds([]);
      setCampaignMediaOverride(null);
      setScheduledAtLocal("");
      setScheduleDate("");
      setScheduleTime("");
      setSendMode("now");
      setExclusionLog({});
      setCreateStep(1);
      setHighlightCampaignId(campaignId);
      setActiveTab("list");
      if (scheduledAtIso) {
        toastStore.getState().show("تم جدولة الحملة — ستُرسل تلقائياً في الوقت المحدد.", "success");
      } else {
        await waitForCampaignReport(client, campaignId);
        toastStore.getState().show("تم بدء الحملة — تظهر النتيجة في الجدول.", "success");
      }
    } catch (error) {
      toastStore.getState().show(
        formatApiError(error, "تعذر إنشاء الحملة. تحقق من القالب المعتمد، أو أن الجمهور لم يرفض التسويق."),
        "error"
      );
    }
  }

  async function sendCampaignTest() {
    if (!accountId || !templateId) {
      toastStore.getState().show("اختر حساب WhatsApp والقالب المعتمد أولاً.", "error");
      return;
    }
    const phone = testPhone.trim();
    if (phone.length < 8) {
      toastStore.getState().show("أدخل رقم اختبار صالحاً مع رمز الدولة.", "error");
      return;
    }
    setTestingSend(true);
    try {
      const templateParameters = buildSendComponents(selectedTemplate?.components, campaignMediaOverride
        ? { mediaUrl: campaignMediaOverride.public_url, filename: campaignMediaOverride.filename }
        : undefined);
      await api.post("/campaigns/test-send", {
        whatsapp_account_id: accountId,
        template_id: templateId,
        to: phone,
        components: templateParameters
      });
      toastStore.getState().show("تم إرسال رسالة اختبار للرقم المحدد.", "success");
    } catch (error) {
      toastStore.getState().show(formatApiError(error, "تعذر إرسال رسالة الاختبار."), "error");
    } finally {
      setTestingSend(false);
    }
  }

  async function createTrackedLink(event: FormEvent) {
    event.preventDefault();
    const phone = selectedAccount?.display_phone_number;
    if (!phone) {
      toastStore.getState().show("اختر حساب WhatsApp أولاً.", "error");
      return;
    }
    try {
      await api.post("/tracking/links", {
        name: linkName,
        phone_number: phone,
        prefill_message: linkMessage.trim() || null,
        campaign_id: linkCampaignId || null
      });
      setLinkName("");
      setLinkMessage("");
      setLinkCampaignId("");
      await client.invalidateQueries({ queryKey: ["tracked-links"] });
      toastStore.getState().show("تم إنشاء رابط التتبع.", "success");
    } catch {
      toastStore.getState().show("تعذر إنشاء رابط التتبع.", "error");
    }
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toastStore.getState().show(`تم نسخ ${label}.`, "success");
    } catch {
      toastStore.getState().show("تعذر النسخ.", "error");
    }
  }

  useEffect(() => {
    if (activeTab !== "create") return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

  const allSegments = segments.data ?? [];
  const visibleSegments = showAllSegments ? allSegments : allSegments.slice(0, 3);
  const segmentCountQueries = useQueries({
    queries: visibleSegments.map((segment) => ({
      queryKey: ["segment-count", segment.id],
      queryFn: async () =>
        (await api.get<{ count: number }>(`/platform/segments/${segment.id}/count`)).data.count,
      enabled: activeTab === "create" && createStep === 1,
      staleTime: 300_000
    }))
  });

  const templateCategories = useMemo(
    () => Array.from(new Set(accountTemplates.map((item) => (item.category ?? "").toLowerCase()).filter(Boolean))),
    [accountTemplates]
  );
  const templateLanguages = useMemo(
    () => Array.from(new Set(accountTemplates.map((item) => item.language ?? "").filter(Boolean))),
    [accountTemplates]
  );
  const filteredTemplates = useMemo(() => {
    const term = templateSearch.trim().toLowerCase();
    return accountTemplates.filter((item) => {
      if (templateCategory && (item.category ?? "").toLowerCase() !== templateCategory) return false;
      if (templateLanguage && item.language !== templateLanguage) return false;
      if (!term) return true;
      return `${item.name} ${item.body_text ?? ""}`.toLowerCase().includes(term);
    });
  }, [accountTemplates, templateSearch, templateCategory, templateLanguage]);
  const catalogImages = useMemo(
    () => (catalogProducts.data ?? []).filter((item) => item.image_url).slice(0, 14),
    [catalogProducts.data]
  );

  const audiencePageCount = Math.max(1, Math.ceil(filteredContacts.length / AUDIENCE_PAGE_SIZE));
  const currentAudiencePage = Math.min(audiencePage, audiencePageCount);
  const audiencePageRows = filteredContacts.slice(
    (currentAudiencePage - 1) * AUDIENCE_PAGE_SIZE,
    currentAudiencePage * AUDIENCE_PAGE_SIZE
  );
  const allVisibleSelected =
    filteredContacts.length > 0 && filteredContacts.every((item) => selectedContactIdSet.has(item.id));

  const exclusionCounts = useMemo(() => {
    const seen = new Set<string>();
    const counts: Partial<Record<ExclusionKey, number>> = {};
    for (const key of [...PERIOD_EXCLUSION_KEYS, ...META_EXCLUSION_KEYS]) {
      let count = 0;
      for (const id of exclusionLog[key] ?? []) {
        if (selectedContactIdSet.has(id) || seen.has(id)) continue;
        seen.add(id);
        count += 1;
      }
      counts[key] = count;
    }
    return counts;
  }, [exclusionLog, selectedContactIdSet]);
  const sumExclusions = (keys: ExclusionKey[]) => keys.reduce((total, key) => total + (exclusionCounts[key] ?? 0), 0);
  const currentAudienceCount = channelScopedSelectedContacts.length;
  const periodRemovedCount = sumExclusions(PERIOD_EXCLUSION_KEYS);
  const loggedMetaRemovedCount = sumExclusions(META_EXCLUSION_KEYS);
  const campaignRemovedCount =
    preflight && excludeCampaignIds.length
      ? Math.max(0, currentAudienceCount - (preflight.selected_after_isolation ?? currentAudienceCount))
      : 0;
  const pendingMetaRemovedCount = preflight
    ? Math.max(0, currentAudienceCount - campaignRemovedCount - sendableAudienceCount)
    : 0;
  const metaRemovedCount = loggedMetaRemovedCount + pendingMetaRemovedCount;
  const baseAudienceCount = currentAudienceCount + periodRemovedCount + loggedMetaRemovedCount;
  const totalRemovedCount = Math.max(0, baseAudienceCount - sendableAudienceCount);
  const metaRemovedDetail = META_EXCLUSION_KEYS.filter((key) => (exclusionCounts[key] ?? 0) > 0)
    .map((key) => `${EXCLUSION_LABELS[key]} ${formatNumber(exclusionCounts[key])}`)
    .concat(pendingMetaRemovedCount > 0 ? [`غير مؤهل ${formatNumber(pendingMetaRemovedCount)}`] : [])
    .join(" · ");
  const pct = (value: number) => (baseAudienceCount > 0 ? Math.round((value / baseAudienceCount) * 100) : 0);
  const coldInAudience = preflight
    ? (preflight.cold_audience_contact_ids ?? []).filter((id) => selectedContactIdSet.has(id)).length
    : 0;
  const preflightAgeLabel = preflightAt
    ? (() => {
        const minutes = Math.max(0, Math.floor((nowTick - preflightAt) / 60_000));
        return minutes < 1 ? "الآن" : `قبل ${formatNumber(minutes)} دقيقة`;
      })()
    : "لم يُفحص بعد";

  const selectedOrganization = (organizations.data ?? []).find((item) => item.id === organizationId) ?? null;
  const selectedChannel = (channels.data ?? []).find((item) => item.id === (channelId || selectedAccountChannelId)) ?? null;
  const accountLabel = selectedAccount
    ? [selectedAccount.verified_name || selectedAccount.channel_name, selectedAccount.display_phone_number].filter(Boolean).join(" · ")
    : "—";
  const audienceSourcesLabel =
    [
      manualSelectedCount > 0 || (baseAudienceCount > 0 && !excelAudienceIds.length && !segmentAudienceIds.length)
        ? "جهات الاتصال"
        : null,
      segmentAudienceIds.length > 0 ? "شريحة" : null,
      excelAudienceIds.length > 0 ? "Excel" : null
    ]
      .filter(Boolean)
      .join(" + ") || "—";
  const scheduleLabel =
    sendMode === "schedule"
      ? scheduledAtLocal
        ? formatDateTime(new Date(scheduledAtLocal).toISOString())
        : "لم يُحدد"
      : "إرسال فوري";
  const canApprove = (currentUser.data?.permissions ?? []).includes("campaigns.approve");
  const mediaMissing = Boolean(templateHeader && !templateHeader.mediaUrl && !campaignMediaOverride);
  const readiness: Array<{ tone: "ok" | "wait" | "warn"; text: string }> = [
    sendableAudienceCount > 0
      ? { tone: "ok", text: `الجمهور محدد: ${formatNumber(sendableAudienceCount)} عميلاً بعد الاستبعاد` }
      : { tone: "warn", text: "لا يوجد مستلمون مؤهلون بعد — عد إلى خطوة الجمهور" },
    name.trim()
      ? { tone: "ok", text: `اسم الحملة: ${name.trim()}` }
      : { tone: "warn", text: "أدخل اسم الحملة في خطوة الجمهور" },
    selectedTemplate
      ? { tone: "ok", text: `القالب ${selectedTemplate.name} معتمد من Meta` }
      : { tone: "wait", text: "اختر قالباً معتمداً في خطوة الرسالة" },
    ...(mediaMissing ? [{ tone: "warn" as const, text: "القالب يتطلب وسائط في الرأس — اختر صورة أو ارفع ملفاً" }] : []),
    preflightAt
      ? { tone: "ok", text: `تم فحص الجمهور عبر Meta ${preflightAgeLabel}` }
      : { tone: "wait", text: "لم يُفحص الجمهور عبر Meta بعد" },
    sendableAudienceCount <= CAMPAIGN_MAX_RECIPIENTS
      ? { tone: "ok", text: `العدد ضمن الحد الأقصى للحملة (${formatNumber(CAMPAIGN_MAX_RECIPIENTS)})` }
      : { tone: "warn", text: `العدد يتجاوز الحد الأقصى للحملة (${formatNumber(CAMPAIGN_MAX_RECIPIENTS)})` },
    ...(sendMode === "schedule" && !scheduledAtLocal
      ? [{ tone: "warn" as const, text: "حدد تاريخ ووقت الجدولة" }]
      : []),
    canApprove
      ? { tone: "ok", text: "لديك صلاحية الاعتماد — تبدأ الحملة مباشرة بعد الإنشاء" }
      : { tone: "warn", text: "الحملة تحتاج اعتماد مدير قبل بدء الإرسال" }
  ];
  const canSubmit =
    sendableAudienceCount > 0 &&
    Boolean(name.trim()) &&
    Boolean(selectedTemplate) &&
    !mediaMissing &&
    !(sendMode === "schedule" && !scheduledAtLocal);

  const testSuggestions = useMemo(() => {
    const term = testQuery.trim().toLowerCase();
    if (term.length < 2) return [];
    return (contacts.data ?? [])
      .filter((item) =>
        `${item.display_name ?? ""} ${item.external_address}`.toLowerCase().includes(term)
      )
      .slice(0, 6);
  }, [contacts.data, testQuery]);
  const testContact = testContactId ? contactById.get(testContactId) ?? null : null;

  function updateSchedule(date: string, time: string) {
    setScheduleDate(date);
    setScheduleTime(time);
    setScheduledAtLocal(date && time ? `${date}T${time}` : "");
  }

  function selectSendMode(mode: "now" | "schedule") {
    setSendMode(mode);
    if (mode === "now") setScheduledAtLocal("");
    else setScheduledAtLocal(scheduleDate && scheduleTime ? `${scheduleDate}T${scheduleTime}` : "");
  }

  type MetaTile = {
    id: string;
    label: string;
    value: number;
    icon: CampaignIconName;
    tone: "g" | "t" | "s" | "r" | "a" | "p" | "b";
    exclusion?: { key: ExclusionKey; ids: string[]; onApply?: () => void };
    note?: string;
  };
  const metaTiles: MetaTile[] = preflight
    ? [
        { id: "eligible", label: "مؤهل للإرسال", value: sendableAudienceCount, icon: "check", tone: "g" },
        { id: "reachable", label: "قابل للوصول", value: preflight.reachable ?? 0, icon: "send", tone: "t" },
        {
          id: "unreachable",
          label: "غير قابل للوصول",
          value: preflight.unreachable ?? 0,
          icon: "phoneOff",
          tone: "s",
          exclusion: { key: "unreachable", ids: preflight.unreachable_contact_ids ?? [], onApply: () => setExcludeUnreachable(true) }
        },
        {
          id: "risky",
          label: "محفوف بالمخاطر",
          value: preflight.risky ?? 0,
          icon: "alert",
          tone: "a",
          exclusion: { key: "risky", ids: preflight.risky_contact_ids ?? [], onApply: () => setExcludeRisky(true) }
        },
        {
          id: "invalid",
          label: "رقم غير صالح",
          value: preflight.invalid_phone ?? 0,
          icon: "x",
          tone: "r",
          exclusion: { key: "invalid", ids: preflight.invalid_phone_contact_ids ?? [], onApply: () => setExcludeUnreachable(true) }
        },
        {
          id: "dnd",
          label: "عدم الإزعاج",
          value: autoDndApplied ? autoDndExcludedCount : preflight.marketing_opt_out ?? 0,
          icon: "bellOff",
          tone: "p",
          note: "يُستبعد تلقائياً"
        },
        {
          id: "cold",
          label: "بدون تفاعل سابق",
          value: preflight.cold_audience ?? preflight.never_messaged,
          icon: "snow",
          tone: "b",
          exclusion: { key: "cold", ids: preflight.cold_audience_contact_ids ?? [] }
        },
        {
          id: "previously_sent",
          label: "سبق إرسالهم",
          value: preflight.previously_sent ?? 0,
          icon: "refresh",
          tone: "s",
          exclusion: { key: "previously_sent", ids: preflight.previously_sent_contact_ids ?? [], onApply: () => setOnlyNeverSent(true) }
        },
        ...((preflight.sent_in_period_contact_ids?.length ?? 0) > 0 || (exclusionCounts.sent_in_period ?? 0) > 0
          ? [
              {
                id: "sent_in_period",
                label: "أُرسل لهم في الفترة",
                value: preflight.sent_in_period ?? 0,
                icon: "calendar" as const,
                tone: "s" as const,
                exclusion: {
                  key: "sent_in_period" as const,
                  ids: preflight.sent_in_period_contact_ids ?? [],
                  onApply: () => setExcludeSentInPeriod(true)
                }
              }
            ]
          : [])
      ]
    : [];

  function toggleMetaExclusion(tile: MetaTile) {
    if (!tile.exclusion) return;
    const { key, ids, onApply } = tile.exclusion;
    if ((exclusionCounts[key] ?? 0) > 0) {
      restoreExclusion(key);
      return;
    }
    removeContactsFromSelection(
      ids.filter((id) => selectedContactIdSet.has(id)),
      tile.label,
      key
    );
    onApply?.();
  }

  const summaryRows: Array<[string, string]> =
    createStep === 1
      ? [
          ["اسم الحملة", name.trim() || "—"],
          ["الفرع", selectedOrganization?.name ?? "—"],
          ["القناة", selectedChannel?.name ?? "—"],
          ["المصادر", audienceSourcesLabel],
          ["الرسالة", selectedTemplate?.name ?? "—"],
          ["التوقيت", sendMode === "schedule" ? scheduleLabel : "—"]
        ]
      : createStep === 2
        ? [
            ["اسم الحملة", name.trim() || "—"],
            ["الحساب", accountLabel],
            ["القالب", selectedTemplate?.name ?? "—"],
            ["الجمهور", formatNumber(currentAudienceCount)]
          ]
        : createStep === 3
          ? [
              ["اسم الحملة", name.trim() || "—"],
              ["إجمالي الرسائل", formatNumber(sendableAudienceCount)],
              ["القالب", selectedTemplate?.name ?? "—"],
              ["الجمهور المختار", formatNumber(baseAudienceCount)],
              ["فحص Meta", preflightAgeLabel],
              ["التوقيت", sendMode === "schedule" ? scheduleLabel : "—"]
            ]
          : [
              ["اسم الحملة", name.trim() || "—"],
              ["الحساب", selectedAccount?.display_phone_number ?? "—"],
              ["القالب", selectedTemplate ? `${selectedTemplate.name}${selectedTemplate.language ? ` · ${selectedTemplate.language}` : ""}` : "—"],
              ["زر عدم الإزعاج", includeOptOutOption ? "مفعّل" : "غير مفعّل"],
              ["الموعد", scheduleLabel]
            ];
  const summaryBig =
    createStep === 1
      ? { label: "الجمهور المحدد", value: currentAudienceCount, delta: `من ${formatNumber(filteredContacts.length)} ظاهر`, neg: false }
      : createStep === 2
        ? { label: "الجمهور المحدد", value: currentAudienceCount, delta: audienceSourcesLabel, neg: false }
        : createStep === 3
          ? {
              label: "المستلمون المستهدفون",
              value: sendableAudienceCount,
              delta: totalRemovedCount > 0 ? `−${formatNumber(totalRemovedCount)} بعد الاستبعاد` : "بدون استبعادات",
              neg: totalRemovedCount > 0
            }
          : { label: "سيُرسل إلى", value: sendableAudienceCount, delta: "عميلاً مؤهلاً", neg: false };

  function renderSummaryCard() {
    return (
      <div className="cw-card">
        <div className="cw-card-h">
          <div>
            <h3>ملخص الحملة</h3>
            <p>يتحدث مع كل خطوة</p>
          </div>
        </div>
        <div className="cw-card-b">
          <div className="cw-big">
            <small>{summaryBig.label}</small>
            <strong>{formatNumber(summaryBig.value)}</strong>
            <span className={`delta${summaryBig.neg ? " neg" : ""}`}>{summaryBig.delta}</span>
          </div>
          <div style={{ marginTop: 8 }}>
            {summaryRows.map(([label, value]) => (
              <div key={label} className="cw-sum-row">
                <span>{label}</span>
                <b title={value}>{value}</b>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const templatePreview = selectedTemplate ? (
    <WhatsAppTemplatePreview
      compact
      bodyText={selectedTemplate.body_text}
      components={selectedTemplate.components}
      mediaOverride={
        campaignMediaOverride
          ? { mediaUrl: campaignMediaOverride.public_url, filename: campaignMediaOverride.filename }
          : undefined
      }
      businessName={selectedAccount?.verified_name || selectedAccount?.display_phone_number || "نشاطك التجاري"}
      templateName={selectedTemplate.name}
    />
  ) : null;

  return (
    <main className={`page campaigns-page${activeTab === "list" ? " campaigns-page-dashboard" : ""}`}>
      <CampaignsDashboard
        userId={currentUser.data?.email}
        permissions={currentUser.data?.permissions ?? []}
        channelOptions={channelFilterOptions}
        actionBusyId={actionBusyId}
        focusCampaignId={highlightCampaignId}
        onFocusHandled={() => setHighlightCampaignId(null)}
        hidden={activeTab !== "list" || Boolean(reportCampaignId)}
        handlers={{
          onPause: handlePause,
          onCancel: handleCancel,
          onArchive: handleArchive,
          onUnarchive: handleUnarchive,
          onDeleteDraft: handleDeleteDraft,
          onStartDraft: startDraftCampaign,
          onFollowUp: createFollowUp,
          onDuplicate: duplicateCampaign,
          onOpenReport: (id) => openReport(id),
          onCreate: () => setActiveTab("create"),
          onLinks: () => setActiveTab("links")
        }}
      />

      {activeTab === "list" && reportCampaignId && (
        <section className="card campaigns-full-report">
          <div className="campaigns-subpage-bar">
            <button type="button" className="secondary-button compact" onClick={() => openReport(null)}>
              {i18n.dir() === "rtl" ? "→" : "←"} {i18n.t("campaignsUi.fullReport.back")}
            </button>
            <div>
              <h2>{i18n.t("campaignsUi.fullReport.title")}</h2>
              {reportCampaignDetails.data && <small>{reportCampaignDetails.data.name}</small>}
            </div>
          </div>
          <CampaignRecipientsPanel
            campaignId={reportCampaignId}
            status={reportCampaignDetails.data?.status}
            report={reportCampaign.data}
            archivedAt={reportCampaignDetails.data?.archived_at}
            showArchived={Boolean(reportCampaignDetails.data?.archived_at)}
            onArchive={reportCampaignDetails.data && !reportCampaignDetails.data.archived_at ? () => handleArchive(reportCampaignId) : undefined}
            onUnarchive={reportCampaignDetails.data?.archived_at ? () => handleUnarchive(reportCampaignId) : undefined}
            onClose={() => openReport(null)}
            actionBusy={actionBusyId === reportCampaignId}
          />
        </section>
      )}

      {activeTab !== "list" && (
        <div className="campaigns-subpage-bar">
          <button type="button" className="secondary-button compact" onClick={() => setActiveTab("list")}>
            {i18n.dir() === "rtl" ? "→" : "←"} {i18n.t("campaignsUi.backToCampaigns")}
          </button>
          <div className="campaigns-page-tabs">
            <button
              type="button"
              className={activeTab === "create" ? "campaigns-tab active" : "campaigns-tab"}
              onClick={() => setActiveTab("create")}
            >
              إنشاء حملة
            </button>
            <button
              type="button"
              className={activeTab === "links" ? "campaigns-tab active" : "campaigns-tab"}
              onClick={() => setActiveTab("links")}
            >
              روابط التتبع
            </button>
          </div>
          <Link to="/templates" className="secondary-button compact">القوالب ←</Link>
        </div>
      )}

      {activeTab === "create" && (
        <section ref={createRef} className="cw">
          <div className="cw-head">
            <h1>إنشاء حملة جديدة</h1>
            <p>أربع خطوات: الجمهور ← الرسالة ← المراجعة ← الإرسال. لن تُرسل أي رسالة قبل الخطوة الأخيرة.</p>
          </div>

          <div className="cw-card cw-stepper" role="tablist" aria-label="خطوات إنشاء الحملة">
            {WIZARD_STEPS.map(({ step, title, hint }) => {
              const state = step < createStep ? "done" : step === createStep ? "on" : "";
              return (
                <button
                  key={step}
                  type="button"
                  role="tab"
                  aria-selected={step === createStep}
                  className={`cw-step ${state}`}
                  onClick={() => goToStep(step)}
                >
                  <span className="cw-step-num">{step < createStep ? <CIcon name="check" size={15} /> : step}</span>
                  <span>
                    <b>{title}</b>
                    <small>{hint}</small>
                  </span>
                </button>
              );
            })}
          </div>

          <form id="campaign-create-form" onSubmit={create} hidden />

          {createStep === 1 && (
            <div className="cw-grid">
              <div className="cw-stack">
                <div className="cw-card">
                  <div className="cw-card-h">
                    <div>
                      <h3>هوية الحملة</h3>
                      <p>اسم واضح يسهّل العثور على الحملة ومقارنة نتائجها لاحقاً.</p>
                    </div>
                  </div>
                  <div className="cw-card-b cw-row cw-cols-3">
                    <label className="cw-field">
                      اسم الحملة
                      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="عرض نهاية العام" />
                    </label>
                    <label className="cw-field">
                      الفرع
                      <select value={organizationId} onChange={(e) => onOrganizationChange(e.target.value)}>
                        <option value="">اختر الفرع</option>
                        {(organizations.data ?? []).map((item) => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="cw-field">
                      القناة
                      <select value={channelId} onChange={(e) => setChannelId(e.target.value)} disabled={!organizationId}>
                        <option value="">اختر القناة</option>
                        {orgChannels.map((item) => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                <div className="cw-card">
                  <div className="cw-card-h">
                    <div>
                      <h3>مصدر الجمهور</h3>
                      <p>أضف الجمهور من أي مصدر. يمكن دمج أكثر من مصدر.</p>
                    </div>
                  </div>
                  <div className="cw-card-b cw-row" style={{ gap: 14 }}>
                    <div className="cw-sources">
                      <div className={`cw-tile${manualSelectedCount > 0 ? " on" : ""}`}>
                        <div className="cw-tile-top">
                          <span className="cw-ico g"><CIcon name="users" /></span>
                          <div>
                            <b>جهات الاتصال</b>
                            <small>اختر من الجدول بالبحث والفلاتر</small>
                          </div>
                        </div>
                        <div className="cw-tile-actions">
                          <span className="cw-badge g plain">{formatNumber(currentAudienceCount)} محدد</span>
                        </div>
                      </div>

                      <div className={`cw-tile${segmentSelectedCount > 0 ? " on" : ""}`}>
                        <div className="cw-tile-top">
                          <span className="cw-ico p"><CIcon name="layers" /></span>
                          <div>
                            <b>شريحة محفوظة</b>
                            <small>دمج شريحة جاهزة أو استبدال الجمهور بها</small>
                          </div>
                        </div>
                        {allSegments.length === 0 ? (
                          <small>لا توجد شرائح محفوظة بعد.</small>
                        ) : (
                          <div className="cw-seg-list">
                            {visibleSegments.map((segment, index) => {
                              const count = segmentCountQueries[index]?.data;
                              const on = selectedSegmentId === segment.id;
                              return (
                                <button
                                  key={segment.id}
                                  type="button"
                                  className={`cw-seg-item${on ? " on" : ""}`}
                                  onClick={() => setSelectedSegmentId(on ? "" : segment.id)}
                                >
                                  <span className={`cw-radio${on ? " on" : ""}`} />
                                  <b>{segment.name}</b>
                                  <span className="cnt">{typeof count === "number" ? formatNumber(count) : "…"}</span>
                                </button>
                              );
                            })}
                            {allSegments.length > 3 && (
                              <button type="button" className="cw-link" style={{ fontSize: 12 }} onClick={() => setShowAllSegments((v) => !v)}>
                                {showAllSegments ? "عرض أقل" : `عرض كل الشرائح (${formatNumber(allSegments.length)})`}
                              </button>
                            )}
                          </div>
                        )}
                        {selectedSegmentId && (
                          <div className="cw-tile-actions">
                            <button
                              type="button"
                              className="cw-btn cw-btn-sm cw-btn-soft"
                              disabled={loadingSegmentAudience}
                              onClick={() => void loadSegmentAudience("merge")}
                            >
                              {loadingSegmentAudience ? "جارٍ التحميل..." : "دمج الشريحة"}
                            </button>
                            <button
                              type="button"
                              className="cw-btn cw-btn-sm cw-btn-ghost"
                              disabled={loadingSegmentAudience}
                              onClick={() => void loadSegmentAudience("replace")}
                            >
                              استبدال الجمهور
                            </button>
                          </div>
                        )}
                      </div>

                      <form className={`cw-tile${excelSelectedCount > 0 ? " on" : ""}`} onSubmit={importAudience}>
                        <div className="cw-tile-top">
                          <span className="cw-ico b"><CIcon name="file" /></span>
                          <div>
                            <b>ملف Excel / CSV</b>
                            <small>
                              الأعمدة: <span className="ltr">name · phone · region</span>
                            </small>
                          </div>
                        </div>
                        <div className="cw-tile-actions">
                          <label className={`cw-btn cw-btn-sm${!canImportExcel || importingAudience ? " is-disabled" : ""}`} aria-disabled={!canImportExcel || importingAudience}>
                            <CIcon name="upload" size={15} />
                            {importingAudience ? "جارٍ الرفع..." : "رفع ملف"}
                            <input
                              className="cw-file-input"
                              name="file"
                              type="file"
                              accept=".xlsx,.xlsm,.csv,text/csv"
                              disabled={!canImportExcel || importingAudience}
                              onChange={(e) => {
                                if (e.currentTarget.files?.length) e.currentTarget.form?.requestSubmit();
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            className="cw-btn cw-btn-sm cw-btn-ghost"
                            onClick={() => void downloadContactsImportTemplate().catch(() => toastStore.getState().show("تعذر تحميل القالب.", "error"))}
                          >
                            <CIcon name="download" size={15} />
                            قالب Excel
                          </button>
                        </div>
                        {!canImportExcel && <small>اختر الفرع والقناة أولاً.</small>}
                      </form>
                    </div>

                    {(excelAudienceIds.length > 0 || segmentAudienceIds.length > 0 || currentAudienceCount > 0) && (
                      <div className="cw-merge" role="status">
                        <span>
                          الجمهور المدمج: Excel <b>{formatNumber(excelSelectedCount)}</b> · شريحة <b>{formatNumber(segmentSelectedCount)}</b> · يدوي{" "}
                          <b>{formatNumber(manualSelectedCount)}</b> · الإجمالي <b>{formatNumber(currentAudienceCount)}</b>
                        </span>
                        <span className="spacer" />
                        {excelAudienceIds.length > 0 && (
                          <>
                            <button type="button" className="cw-btn cw-btn-sm cw-btn-ghost" onClick={restoreExcelAudience}>إعادة دمج Excel</button>
                            <button type="button" className="cw-btn cw-btn-sm cw-btn-ghost" onClick={clearExcelAudienceSource}>إزالة Excel</button>
                          </>
                        )}
                        {segmentAudienceIds.length > 0 && (
                          <button type="button" className="cw-btn cw-btn-sm cw-btn-ghost" onClick={clearSegmentAudienceSource}>إزالة الشريحة</button>
                        )}
                      </div>
                    )}
                    {hiddenSelectedCount > 0 && (
                      <p className="cw-hint warn" role="alert">
                        <CIcon name="alert" size={14} />
                        {formatNumber(hiddenSelectedCount)} عميل محدّد من قناة أخرى — تم استبعادهم تلقائياً من الإرسال.
                      </p>
                    )}
                  </div>
                </div>

                <div className="cw-card cw-card-clip">
                  <div className="cw-card-h pad">
                    <div>
                      <h3>جهات الاتصال</h3>
                      <p>
                        يُعرض حتى {formatNumber(CAMPAIGN_AUDIENCE_LIMIT)} عميل. للجمهور الأكبر ادمج ملف Excel أو شريحة.
                      </p>
                    </div>
                    <div className="cw-seg">
                      <button type="button" className={showSelectedOnly ? "" : "on"} onClick={() => setShowSelectedOnly(false)}>
                        الكل ({formatNumber(contacts.data?.length ?? 0)})
                      </button>
                      <button type="button" className={showSelectedOnly ? "on" : ""} onClick={() => setShowSelectedOnly(true)}>
                        المحدد فقط ({formatNumber(currentAudienceCount)})
                      </button>
                    </div>
                  </div>
                  <div className="cw-toolbar">
                    <label className="cw-search">
                      <CIcon name="search" size={17} />
                      <input
                        value={contactSearch}
                        onChange={(e) => {
                          setContactSearch(e.target.value);
                          setAudiencePage(1);
                        }}
                        placeholder="اسم، رقم، منطقة، تصنيف…"
                      />
                    </label>
                    <select
                      className="cw-select"
                      value={audienceSegmentFilterId}
                      onChange={(e) => {
                        setAudienceSegmentFilterId(e.target.value);
                        setAudiencePage(1);
                      }}
                      aria-label="تصفية بالشريحة"
                    >
                      <option value="">كل الشرائح</option>
                      {allSegments.map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </select>
                    <SearchableMultiFilter
                      compact
                      label="الفرع"
                      allLabel="كل الأفرع"
                      values={audienceOrganizationIds}
                      options={(organizations.data ?? []).map((org) => ({ value: org.id, label: org.name }))}
                      onChange={setAudienceOrganizationIds}
                    />
                    <SearchableMultiFilter
                      compact
                      label="القناة"
                      allLabel="كل القنوات"
                      values={audienceChannelIds}
                      options={orgChannels.map((channel) => ({ value: channel.id, label: channel.name }))}
                      onChange={setAudienceChannelIds}
                    />
                  </div>
                  <div className="cw-selbar">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={(e) => {
                        const ids = filteredContacts.map((c) => c.id);
                        if (e.target.checked) setSelectedContacts((current) => mergeContactIds(current, ids));
                        else {
                          const visible = new Set(ids);
                          setSelectedContacts((current) => current.filter((id) => !visible.has(id)));
                        }
                      }}
                      aria-label="تحديد الكل الظاهر"
                    />
                    <span>
                      تم تحديد <b>{formatNumber(visibleSelectedCount)}</b> من {formatNumber(filteredContacts.length)} ظاهر
                    </span>
                    <span className="spacer" />
                    <button
                      type="button"
                      className="cw-btn cw-btn-sm"
                      onClick={() => {
                        const ids = filteredContacts.map((c) => c.id);
                        setSelectedContacts((current) => {
                          const base = selectedAccountChannelId
                            ? current.filter((id) => contactById.get(id)?.channel_id === selectedAccountChannelId)
                            : current;
                          return mergeContactIds(base, ids);
                        });
                      }}
                    >
                      تحديد كل الظاهر ({formatNumber(filteredContacts.length)})
                    </button>
                    <button
                      type="button"
                      className="cw-btn cw-btn-sm cw-btn-ghost"
                      onClick={() => {
                        const visible = new Set(filteredContacts.map((c) => c.id));
                        setSelectedContacts((current) => current.filter((id) => !visible.has(id)));
                      }}
                    >
                      إلغاء تحديد الظاهر
                    </button>
                    <button type="button" className="cw-btn cw-btn-sm cw-btn-ghost" onClick={clearAllAudience}>
                      إلغاء الكل
                    </button>
                  </div>
                  <div className="cw-table-wrap">
                    <table className="cw-table contacts-erp-table-filter-headers">
                      <thead>
                        <tr>
                          <th className="contacts-col-check" />
                          <th>الاسم</th>
                          <th>الهاتف</th>
                          <th className="contacts-th-filter">
                            <SearchableMultiFilter
                              variant="header"
                              label="الجنس"
                              allLabel="كل الأجناس"
                              values={audienceGenders}
                              options={[
                                { value: "male", label: "ذكر" },
                                { value: "female", label: "أنثى" },
                                { value: "unknown", label: "غير محدد" }
                              ]}
                              onChange={setAudienceGenders}
                            />
                          </th>
                          <th className="contacts-th-filter">
                            <SearchableMultiFilter
                              variant="header"
                              label="المنطقة"
                              allLabel="كل المناطق"
                              values={audienceRegions}
                              options={availableRegions.map((regionName) => {
                                const count = regionCountByName.get(regionName) ?? 0;
                                return {
                                  value: regionName,
                                  label: count > 0 ? `${regionName} (${count.toLocaleString("ar")})` : regionName
                                };
                              })}
                              onChange={setAudienceRegions}
                            />
                          </th>
                          <th className="contacts-th-filter">
                            <SearchableMultiFilter
                              variant="header"
                              label="التصنيف"
                              allLabel="كل التصنيفات"
                              values={audienceTagIds}
                              options={organizationTags.map((tag) => ({ value: tag.id, label: tag.name }))}
                              onChange={setAudienceTagIds}
                            />
                          </th>
                          <th className="contacts-th-filter">
                            <SearchableMultiFilter
                              variant="header"
                              label="الاهتمامات"
                              allLabel="كل الاهتمامات"
                              values={audienceInterestIds}
                              options={(interests.data ?? []).map((interest) => ({ value: interest.id, label: interest.label }))}
                              onChange={setAudienceInterestIds}
                            />
                          </th>
                          <th className="contacts-th-filter">
                            <SearchableMultiFilter
                              variant="header"
                              label="حالة واتساب"
                              allLabel="كل الحالات"
                              values={audienceWhatsappStatuses}
                              options={Object.entries(WHATSAPP_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
                              onChange={setAudienceWhatsappStatuses}
                            />
                          </th>
                          <th className="contacts-th-filter">
                            <SearchableMultiFilter
                              variant="header"
                              label="المرحلة"
                              allLabel="كل المراحل"
                              values={audienceLifecycleStages}
                              options={Object.entries(LIFECYCLE_LABELS).map(([value, label]) => ({ value, label }))}
                              onChange={setAudienceLifecycleStages}
                            />
                          </th>
                          <th className="contacts-th-filter">
                            <ExcelDateMultiFilter
                              variant="header"
                              label="آخر حملة"
                              allLabel="كل التواريخ"
                              dates={lastCampaignDates}
                              values={audienceLastCampaignDates}
                              onChange={setAudienceLastCampaignDates}
                            />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {contacts.isLoading && (
                          <tr>
                            <td colSpan={10} className="cw-empty">جارٍ تحميل جهات الاتصال…</td>
                          </tr>
                        )}
                        {!contacts.isLoading && audiencePageRows.length === 0 && (
                          <tr>
                            <td colSpan={10} className="cw-empty">
                              {organizationId ? "لا يوجد عملاء مطابقون للفلاتر الحالية." : "اختر الفرع لعرض جهات الاتصال."}
                            </td>
                          </tr>
                        )}
                        {audiencePageRows.map((item) => {
                          const checked = selectedContactIdSet.has(item.id);
                          return (
                            <tr key={item.id} className={checked ? "sel" : undefined}>
                              <td className="contacts-col-check">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setSelectedContacts((current) => {
                                      const scoped = selectedAccountChannelId
                                        ? current.filter((id) => contactById.get(id)?.channel_id === selectedAccountChannelId)
                                        : current;
                                      return e.target.checked
                                        ? mergeContactIds(scoped, [item.id])
                                        : scoped.filter((id) => id !== item.id);
                                    });
                                  }}
                                  aria-label={`تحديد ${item.display_name || item.external_address}`}
                                />
                              </td>
                              <td><b style={{ fontWeight: 600 }}>{item.display_name || "—"}</b></td>
                              <td><span className="ltr">{item.external_address}</span></td>
                              <td>{formatGenderLabel(item.gender)}</td>
                              <td>{item.region || "—"}</td>
                              <td>
                                {(item.tag_labels ?? []).length > 0 ? (
                                  <div className="contacts-tags-cell">
                                    {(item.tag_labels ?? []).map((label) => {
                                      const colors = tagChipColor(label);
                                      return (
                                        <span
                                          key={`${item.id}-tag-${label}`}
                                          className="contacts-tag-chip contacts-tag-chip-active"
                                          style={{ background: colors.bg, color: colors.text, borderColor: colors.border }}
                                        >
                                          {label}
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td>
                                {(item.interest_labels ?? []).length > 0 ? (
                                  <div className="contacts-tags-cell">
                                    {(item.interest_labels ?? []).map((label) => (
                                      <span key={`${item.id}-interest-${label}`} className="contacts-tag-chip contacts-interest-chip contacts-tag-chip-active">
                                        {label}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td>
                                <span className={`contacts-wa-status contacts-wa-status-${whatsappStatusTone(item.whatsapp_status)}`}>
                                  {formatWhatsAppStatus(item)}
                                </span>
                              </td>
                              <td>{formatLifecycleStage(item.lifecycle_stage)}</td>
                              <td>{item.last_campaign_at ? formatContactDate(item.last_campaign_at) : "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="cw-pager">
                    <span>
                      {filteredContacts.length
                        ? `${formatNumber((currentAudiencePage - 1) * AUDIENCE_PAGE_SIZE + 1)}–${formatNumber(
                            Math.min(currentAudiencePage * AUDIENCE_PAGE_SIZE, filteredContacts.length)
                          )} من ${formatNumber(filteredContacts.length)}`
                        : "0"}
                    </span>
                    {audiencePageCount > 1 && (
                      <div className="cw-pages">
                        {pageWindow(currentAudiencePage, audiencePageCount).map((page, index) =>
                          page === "gap" ? (
                            <span key={`gap-${index}`}>…</span>
                          ) : (
                            <button
                              key={page}
                              type="button"
                              className={page === currentAudiencePage ? "on" : ""}
                              onClick={() => setAudiencePage(page)}
                            >
                              {formatNumber(page)}
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <aside className="cw-rail">{renderSummaryCard()}</aside>
            </div>
          )}

          {createStep === 2 && (
            <div className="cw-grid wide-rail">
              <div className="cw-stack">
                <div className="cw-card">
                  <div className="cw-card-h">
                    <div>
                      <h3>رقم الإرسال</h3>
                      <p>حساب واتساب الذي ستُرسل منه الحملة. القوالب أدناه تتبع هذا الحساب.</p>
                    </div>
                  </div>
                  <div className="cw-card-b cw-row cw-narrow">
                    <label className="cw-field">
                      حساب WhatsApp
                      <select
                        value={accountId}
                        onChange={(e) => {
                          const nextAccountId = e.target.value;
                          setAccountId(nextAccountId);
                          const account = (accounts.data ?? []).find((item) => item.id === nextAccountId);
                          if (account?.channel_id) setChannelId(account.channel_id);
                          setTemplateId("");
                          setCampaignMediaOverride(null);
                          setPreflight(null);
                        }}
                      >
                        <option value="">اختر الحساب</option>
                        {(accounts.data ?? []).map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.channel_name ? `${item.channel_name} · ` : ""}
                            {item.verified_name || item.display_phone_number}
                            {item.verified_name ? ` · ${item.display_phone_number}` : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                <div className="cw-card cw-card-clip">
                  <div className="cw-card-h pad">
                    <div>
                      <h3>القالب المعتمد</h3>
                      <p>تظهر القوالب المعتمدة من Meta لهذا الحساب فقط.</p>
                    </div>
                    <Link to="/templates" className="cw-link">
                      <CIcon name="refresh" size={14} />
                      مزامنة من Meta
                    </Link>
                  </div>
                  <div className="cw-toolbar">
                    <label className="cw-search">
                      <CIcon name="search" size={17} />
                      <input value={templateSearch} onChange={(e) => setTemplateSearch(e.target.value)} placeholder="ابحث باسم القالب أو نصه…" />
                    </label>
                    <select className="cw-select" value={templateCategory} onChange={(e) => setTemplateCategory(e.target.value)} aria-label="الفئة">
                      <option value="">كل الفئات</option>
                      {templateCategories.map((item) => (
                        <option key={item} value={item}>{TEMPLATE_CATEGORY_LABELS[item] ?? item}</option>
                      ))}
                    </select>
                    <select className="cw-select" value={templateLanguage} onChange={(e) => setTemplateLanguage(e.target.value)} aria-label="اللغة">
                      <option value="">كل اللغات</option>
                      {templateLanguages.map((item) => (
                        <option key={item} value={item}>{item}</option>
                      ))}
                    </select>
                  </div>
                  <div className="cw-card-b cw-tpl-list">
                    {!accountId && <p className="cw-hint">اختر حساب WhatsApp أولاً لعرض قوالبه.</p>}
                    {accountId && accountTemplates.length === 0 && (
                      <p className="cw-hint warn">
                        <CIcon name="alert" size={14} />
                        <span>
                          لا توجد قوالب معتمدة لهذا الحساب. افتح <Link to="/templates">صفحة القوالب</Link> ← «مزامنة من Meta» ← اختر نفس الحساب.
                        </span>
                      </p>
                    )}
                    {accountId && accountTemplates.length > 0 && filteredTemplates.length === 0 && (
                      <p className="cw-hint">لا توجد قوالب مطابقة للبحث.</p>
                    )}
                    {filteredTemplates.map((item) => {
                      const on = item.id === templateId;
                      const category = (item.category ?? "").toLowerCase();
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`cw-tpl${on ? " on" : ""}`}
                          onClick={() => {
                            setTemplateId(item.id);
                            if (!on) setCampaignMediaOverride(null);
                          }}
                        >
                          <span className={`cw-radio${on ? " on" : ""}`} />
                          <span style={{ minWidth: 0 }}>
                            <b>{item.name}</b>
                            <small>{item.body_text || "—"}</small>
                          </span>
                          <span className="cw-tpl-tags">
                            {category && <span className="cw-badge s plain">{TEMPLATE_CATEGORY_LABELS[category] ?? category}</span>}
                            {item.language && <span className="cw-badge s plain">{item.language}</span>}
                            <span className="cw-badge g">معتمد</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {templateHeader && (
                  <div className="cw-card">
                    <div className="cw-card-h">
                      <div>
                        <h3>{HEADER_FORMAT_LABELS[templateHeader.format]} رأس القالب</h3>
                        <p>
                          {templateHeader.mediaUrl
                            ? "اختياري: استبدل وسائط الرأس لهذه الحملة فقط، برفع ملف أو من الكتالوج."
                            : "القالب يتطلب وسائط في الرأس — اختر من الكتالوج أو ارفع ملفاً."}
                        </p>
                      </div>
                      {templateHeader.format === "IMAGE" && catalogImages.length > 0 && (
                        <div className="cw-seg">
                          <button type="button" className={mediaSource === "catalog" ? "on" : ""} onClick={() => setMediaSource("catalog")}>من الكتالوج</button>
                          <button type="button" className={mediaSource === "upload" ? "on" : ""} onClick={() => setMediaSource("upload")}>رفع ملف</button>
                        </div>
                      )}
                    </div>
                    <div className="cw-card-b cw-row">
                      <div className="cw-media-pick">
                        {templateHeader.mediaUrl && (
                          <button
                            type="button"
                            className={!campaignMediaOverride ? "on" : ""}
                            style={templateHeader.format === "IMAGE" ? { backgroundImage: `url("${templateHeader.mediaUrl}")` } : undefined}
                            onClick={() => setCampaignMediaOverride(null)}
                          >
                            {templateHeader.format !== "IMAGE" && <CIcon name="file" size={22} />}
                            <span className="cap">وسائط القالب</span>
                          </button>
                        )}
                        {templateHeader.format === "IMAGE" && mediaSource === "catalog" && catalogImages.length > 0
                          ? catalogImages.map((product) => (
                              <button
                                key={product.id}
                                type="button"
                                title={product.name}
                                className={campaignMediaOverride?.id === product.id ? "on" : ""}
                                style={{ backgroundImage: `url("${product.image_url}")` }}
                                onClick={() =>
                                  setCampaignMediaOverride({
                                    id: product.id,
                                    filename: `${product.name}.jpg`,
                                    content_type: "image/jpeg",
                                    size_bytes: 0,
                                    object_key: product.id,
                                    public_url: product.image_url as string
                                  })
                                }
                              >
                                <span className="cap">{product.name}</span>
                              </button>
                            ))
                          : null}
                        <label className="up">
                          <CIcon name="upload" size={20} />
                          {uploadingCampaignMedia ? "جارٍ الرفع…" : "رفع ملف"}
                          <input
                            className="cw-file-input"
                            type="file"
                            accept={HEADER_MEDIA_ACCEPT}
                            onChange={(e) => void onCampaignMediaChange(e)}
                            disabled={uploadingCampaignMedia}
                          />
                        </label>
                      </div>
                      {campaignMediaOverride && (
                        <p className="cw-hint">
                          <CIcon name="check" size={14} />
                          الملف المختار: {campaignMediaOverride.filename}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
              <aside className="cw-rail">
                <div className="cw-card cw-preview">
                  <div className="cw-card-h">
                    <div>
                      <h3>معاينة الرسالة</h3>
                      <p>كما ستظهر للعميل في واتساب</p>
                    </div>
                  </div>
                  <div className="cw-card-b">
                    {templatePreview ?? <p className="cw-hint">اختر قالباً لعرض المعاينة.</p>}
                    <p className="cw-hint" style={{ marginTop: 10 }}>
                      <CIcon name="info" size={14} />
                      الأزرار والروابط تأتي من القالب المعتمد نفسه.
                    </p>
                  </div>
                </div>
              </aside>
            </div>
          )}

          {createStep === 3 && (
            <div className="cw-grid">
              <div className="cw-stack">
                <div className="cw-card cw-card-clip">
                  <div className="cw-card-h pad">
                    <div>
                      <h3>تفصيل الجمهور المستهدف</h3>
                      <p>من الجمهور المختار إلى العدد الذي سيُرسل له فعلاً.</p>
                    </div>
                  </div>
                  <div className="cw-bd-row base">
                    <span className="cw-bd-op">=</span>
                    <div><b>الجمهور المختار</b><small>جهات الاتصال المحددة في الخطوة الأولى</small></div>
                    <strong>{formatNumber(baseAudienceCount)}</strong>
                    <div className="cw-bar"><i style={{ width: baseAudienceCount ? "100%" : "0%" }} /></div>
                  </div>
                  <div className="cw-bd-row">
                    <span className="cw-bd-op">−</span>
                    <div>
                      <b>أُرسل لهم خلال الفترة</b>
                      <small>{excludeLookback.from ? `من ${excludeLookback.from} إلى ${excludeLookback.to}` : "لم تُحدد فترة"}</small>
                    </div>
                    <strong>{formatNumber(periodRemovedCount)}</strong>
                    <div className="cw-bar"><i className="neg" style={{ width: `${pct(periodRemovedCount)}%` }} /></div>
                  </div>
                  <div className="cw-bd-row">
                    <span className="cw-bd-op">−</span>
                    <div>
                      <b>ضمن الحملات المستبعدة</b>
                      <small>{excludeCampaignIds.length ? `${formatNumber(excludeCampaignIds.length)} حملة محددة أدناه` : "لم تُحدد حملات"}</small>
                    </div>
                    <strong>{formatNumber(campaignRemovedCount)}</strong>
                    <div className="cw-bar"><i className="neg" style={{ width: `${pct(campaignRemovedCount)}%` }} /></div>
                  </div>
                  <div className="cw-bd-row">
                    <span className="cw-bd-op">−</span>
                    <div>
                      <b>مستبعدون بعد فحص Meta</b>
                      <small>{preflight ? metaRemovedDetail || "لا يوجد" : "بانتظار الفحص"}</small>
                    </div>
                    <strong>{formatNumber(metaRemovedCount)}</strong>
                    <div className="cw-bar"><i className="neg" style={{ width: `${pct(metaRemovedCount)}%` }} /></div>
                  </div>
                  <div className="cw-bd-row total">
                    <span className="cw-bd-op"><CIcon name="check" size={15} /></span>
                    <div><b>المستلمون المستهدفون</b><small>{formatNumber(pct(sendableAudienceCount))}% من الجمهور المختار</small></div>
                    <strong>{formatNumber(sendableAudienceCount)}</strong>
                    <div className="cw-bar"><i style={{ width: `${pct(sendableAudienceCount)}%` }} /></div>
                  </div>
                  <div className="cw-sentence">
                    <CIcon name="send" size={17} />
                    <span>
                      سيتم إرسال <b>{formatNumber(sendableAudienceCount)} رسالة</b> إلى <b>{formatNumber(sendableAudienceCount)} مستلماً</b> — رسالة قالب واحدة لكل مستلم.
                    </span>
                  </div>
                </div>

                {coldInAudience > 0 && (
                  <div className="cw-notice a" role="status">
                    <CIcon name="alert" size={17} />
                    <div>
                      <b>{formatNumber(coldInAudience)} مستلماً لم يسبق لهم التفاعل مع هذا الرقم</b>
                      ستكون هذه أول رسالة يستلمونها منه. تأكد أنهم يتوقعون رسائلك، فكثرة البلاغات تضر بجودة الرقم.
                    </div>
                  </div>
                )}

                <div className="cw-card">
                  <div className="cw-card-b" style={{ paddingTop: 18 }}>
                    <div className="cw-stage">
                      <span className={`cw-stage-dot${excludeLookback.from ? "" : " wait"}`}>
                        {excludeLookback.from ? <CIcon name="check" size={15} /> : 1}
                      </span>
                      <div>
                        <div className="cw-stage-h">
                          <div>
                            <b>الاستبعاد حسب الفترة</b>
                            <p>استبعد من أُرسل لهم خلال المدة الماضية إن كانوا ضمن الجمهور المختار.</p>
                          </div>
                          {periodRemovedCount > 0 && <span className="cw-badge r plain">−{formatNumber(periodRemovedCount)}</span>}
                        </div>
                        <div className="cw-period">
                          {([
                            ["يوم", excludePeriodDays, setExcludePeriodDays],
                            ["شهر", excludePeriodMonths, setExcludePeriodMonths],
                            ["سنة", excludePeriodYears, setExcludePeriodYears]
                          ] as const).map(([label, value, setter]) => (
                            <label key={label} className="cw-field">
                              {label}
                              <input
                                type="number"
                                min={0}
                                inputMode="numeric"
                                placeholder="0"
                                value={value}
                                onChange={(event) => {
                                  setter(event.target.value);
                                  if (parsePeriodCount(event.target.value) > 0) setExcludeSentInPeriod(true);
                                }}
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="cw-stage">
                      <span className={`cw-stage-dot${excludeCampaignIds.length ? "" : " wait"}`}>
                        {excludeCampaignIds.length ? <CIcon name="check" size={15} /> : 2}
                      </span>
                      <div>
                        <div className="cw-stage-h">
                          <div>
                            <b>الاستبعاد حسب الحملات</b>
                            <p>الحملات التي تتقاطع مع جمهورك الحالي. فعّل ما تريد استبعاد جمهوره.</p>
                          </div>
                          {campaignRemovedCount > 0 && <span className="cw-badge r plain">−{formatNumber(campaignRemovedCount)}</span>}
                        </div>
                        {(() => {
                          const periodGroups = (preflight?.campaigns_in_period ?? []).filter(
                            (item) => (item.audience_match_count ?? item.sent_count ?? 0) > 0
                          );
                          if (!preflight) {
                            return <p className="cw-hint" style={{ marginTop: 10 }}>افحص الجمهور أولاً لعرض الحملات المتقاطعة مع التحديد الحالي.</p>;
                          }
                          if (!periodGroups.length) {
                            return <p className="cw-hint" style={{ marginTop: 10 }}>لا توجد حملات تتقاطع مع هذا الجمهور.</p>;
                          }
                          const allSelected = periodGroups.every((item) => excludeCampaignIds.includes(item.id));
                          return (
                            <div className="cw-camp-list">
                              <div className="cw-camp-tools">
                                <small className="cw-muted">{formatNumber(periodGroups.length)} حملة تتقاطع مع الجمهور</small>
                                <button
                                  type="button"
                                  className="cw-link"
                                  onClick={() => {
                                    if (allSelected) {
                                      setExcludeCampaignIds([]);
                                      return;
                                    }
                                    setExcludeCampaignIds(periodGroups.map((item) => item.id));
                                    setExcludeSentInPeriod(true);
                                  }}
                                >
                                  {allSelected ? "إلغاء تحديد الكل" : "تحديد كل الحملات"}
                                </button>
                              </div>
                              <div className="cw-camp-rows">
                              {periodGroups.map((item) => {
                                const checked = excludeCampaignIds.includes(item.id);
                                const tone = STATUS_META[item.status]?.tone ?? "gray";
                                const badgeTone = tone === "green" ? "g" : tone === "red" ? "r" : tone === "amber" || tone === "orange" ? "a" : tone === "blue" ? "b" : "s";
                                return (
                                  <label key={item.id} className={`cw-camp-row${checked ? " on" : ""}`}>
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        if (!checked) setExcludeSentInPeriod(true);
                                        setExcludeCampaignIds((current) =>
                                          checked ? current.filter((id) => id !== item.id) : [...current, item.id]
                                        );
                                      }}
                                      aria-label={`استبعاد ${item.name}`}
                                    />
                                    <b>{item.name}</b>
                                    <span className={`cw-badge ${badgeTone} cw-hide-sm`}>{statusLabel(item.status)}</span>
                                    <span className="cw-muted cw-hide-sm">{formatDate(item.last_sent_at || item.started_at)}</span>
                                    <span className="cw-muted">{formatNumber(item.audience_match_count ?? 0)} متقاطع</span>
                                  </label>
                                );
                              })}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="cw-stage">
                      <span className={`cw-stage-dot${preflight ? " cur" : " wait"}`}>3</span>
                      <div>
                        <div className="cw-stage-h">
                          <div>
                            <b>فحص الجمهور عبر Meta</b>
                            <p>النتيجة مرتبطة بحساب واتساب وجودة الأرقام. أعد الفحص بعد أي تعديل.</p>
                          </div>
                          <button
                            type="button"
                            className="cw-btn cw-btn-sm cw-btn-soft"
                            disabled={preflightBusy || !templateId || !currentAudienceCount}
                            onClick={() => void runAudiencePreflight()}
                          >
                            <CIcon name="refresh" size={15} />
                            {preflightBusy ? "جاري الفحص…" : preflight ? "إعادة الفحص" : "فحص الجمهور"}
                          </button>
                        </div>
                        {!templateId && <p className="cw-hint" style={{ marginTop: 10 }}>اختر القالب في خطوة الرسالة ليبدأ الفحص تلقائياً.</p>}
                        {!preflight && loggedMetaRemovedCount > 0 && (
                          <div className="cw-tile-actions" style={{ marginTop: 12 }}>
                            {META_EXCLUSION_KEYS.filter((key) => (exclusionCounts[key] ?? 0) > 0).map((key) => (
                              <button key={key} type="button" className="cw-btn cw-btn-sm" onClick={() => restoreExclusion(key)}>
                                <CIcon name="restore" size={14} />
                                إعادة {EXCLUSION_LABELS[key]} ({formatNumber(exclusionCounts[key])})
                              </button>
                            ))}
                          </div>
                        )}
                        {preflight && (
                          <>
                            <div className="cw-mini-kpis">
                              {metaTiles.map((tile) => {
                                const excluded = tile.exclusion ? (exclusionCounts[tile.exclusion.key] ?? 0) > 0 : false;
                                const shown = excluded && tile.exclusion ? exclusionCounts[tile.exclusion.key] ?? 0 : tile.value;
                                return (
                                  <div key={tile.id} className="cw-mk">
                                    <span className={`cw-ico ${tile.tone}`}><CIcon name={tile.icon} size={16} /></span>
                                    <div>
                                      <small>{tile.label}</small>
                                      <strong>{formatNumber(shown)}</strong>
                                    </div>
                                    {tile.exclusion ? (
                                      <button
                                        type="button"
                                        role="switch"
                                        aria-checked={excluded}
                                        aria-label={`استبعاد ${tile.label}`}
                                        title={excluded ? "مستبعد — اضغط للإعادة" : "اضغط للاستبعاد"}
                                        className={`cw-switch end${excluded ? " on" : ""}`}
                                        disabled={!excluded && tile.value === 0}
                                        onClick={() => toggleMetaExclusion(tile)}
                                      />
                                    ) : tile.note ? (
                                      <span className="cw-auto end">{tile.note}</span>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                            <p className="cw-hint" style={{ marginTop: 10 }}>
                              <CIcon name="info" size={14} />
                              المفاتيح هي «الاستبعاد بعد الفحص»: المفعّل يُستبعد من الإرسال، وإيقافه يعيد العملاء إلى الجمهور.
                            </p>
                            <div className="cw-meta-line">
                              {preflight.quality_rating && <span>جودة الحساب: <b>{preflight.quality_rating}</b></span>}
                              {preflight.messaging_tier_hint && <span>{preflight.messaging_tier_hint}</span>}
                              <span>آخر فحص: <b>{preflightAgeLabel}</b></span>
                            </div>
                            {preflight.warnings.slice(0, 4).map((warning) => (
                              <p key={warning} className="cw-hint warn" style={{ marginTop: 8 }}>
                                <CIcon name="alert" size={14} />
                                {warning}
                              </p>
                            ))}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="cw-stage">
                      <span className="cw-stage-dot wait">4</span>
                      <div>
                        <div className="cw-stage-h">
                          <div>
                            <b>قبل الانتقال للإرسال</b>
                            <p>خيار عدم الإزعاج يضيف زراً للعميل لإيقاف الرسائل الترويجية.</p>
                          </div>
                        </div>
                        <div className="cw-mk cw-narrow" style={{ marginTop: 12 }}>
                          <span className="cw-ico p"><CIcon name="bellOff" size={16} /></span>
                          <div>
                            <strong style={{ fontSize: 13.5 }}>إظهار زر «عدم الإزعاج» في الرسالة</strong>
                            <small>موصى به لحماية جودة الرقم</small>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={includeOptOutOption}
                            aria-label="إظهار زر عدم الإزعاج"
                            className={`cw-switch end${includeOptOutOption ? " on" : ""}`}
                            onClick={() => setIncludeOptOutOption((value) => !value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <aside className="cw-rail">{renderSummaryCard()}</aside>
            </div>
          )}

          {createStep === 4 && (
            <div className="cw-grid wide-rail">
              <div className="cw-stack">
                <div className="cw-card cw-card-clip">
                  <div className="cw-card-h pad">
                    <div>
                      <h3>مراجعة الحملة</h3>
                      <p>تأكد من كل الإعدادات قبل الإنشاء. اضغط أي خطوة في الأعلى للتعديل.</p>
                    </div>
                  </div>
                  <div className="cw-review">
                    <div className="cw-rv"><small>اسم الحملة</small><b>{name.trim() || "—"}</b></div>
                    <div className="cw-rv"><small>الفرع</small><b>{selectedOrganization?.name ?? "—"}</b></div>
                    <div className="cw-rv"><small>رقم الإرسال</small><b><span className="ltr">{selectedAccount?.display_phone_number ?? "—"}</span></b></div>
                    <div className="cw-rv"><small>مصدر الجمهور</small><b>{audienceSourcesLabel} ({formatNumber(baseAudienceCount)})</b></div>
                    <div className="cw-rv"><small>القالب</small><b>{selectedTemplate ? `${selectedTemplate.name}${selectedTemplate.language ? ` · ${selectedTemplate.language}` : ""}` : "—"}</b></div>
                    <div className="cw-rv"><small>زر عدم الإزعاج</small><b>{includeOptOutOption ? "مفعّل" : "غير مفعّل"}</b></div>
                    <div className="cw-rv hl"><small>المستلمون</small><b>{formatNumber(sendableAudienceCount)}</b></div>
                    <div className="cw-rv hl"><small>إجمالي الرسائل</small><b>{formatNumber(sendableAudienceCount)}</b></div>
                    <div className="cw-rv"><small>الموعد</small><b>{scheduleLabel}</b></div>
                  </div>
                </div>

                <div className="cw-card">
                  <div className="cw-card-h">
                    <div>
                      <h3>توقيت الإرسال</h3>
                      <p>بتوقيت جهازك: <span className="ltr">{localTimeZoneLabel()}</span></p>
                    </div>
                  </div>
                  <div className="cw-card-b cw-row" style={{ gap: 14 }}>
                    <div className="cw-choice">
                      <button type="button" className={`cw-opt${sendMode === "now" ? " on" : ""}`} onClick={() => selectSendMode("now")}>
                        <span className={`cw-radio${sendMode === "now" ? " on" : ""}`} />
                        <span><b>إرسال الآن</b><small>يبدأ الإرسال فور الاعتماد</small></span>
                      </button>
                      <button type="button" className={`cw-opt${sendMode === "schedule" ? " on" : ""}`} onClick={() => selectSendMode("schedule")}>
                        <span className={`cw-radio${sendMode === "schedule" ? " on" : ""}`} />
                        <span><b>جدولة الإرسال</b><small>اختر يوماً ووقتاً محددين</small></span>
                      </button>
                    </div>
                    {sendMode === "schedule" && (
                      <div className="cw-row cw-cols-2 cw-narrow">
                        <label className="cw-field">
                          التاريخ
                          <input type="date" value={scheduleDate} onChange={(e) => updateSchedule(e.target.value, scheduleTime)} />
                        </label>
                        <label className="cw-field">
                          الوقت
                          <input type="time" value={scheduleTime} onChange={(e) => updateSchedule(scheduleDate, e.target.value)} />
                        </label>
                      </div>
                    )}
                  </div>
                </div>

                <div className="cw-card">
                  <div className="cw-card-h">
                    <div>
                      <h3>اختبار القالب قبل البث</h3>
                      <p>اختر جهة اتصال بالاسم أو الرقم، أو اكتب رقماً مباشرة. لا تُحتسب ضمن الحملة.</p>
                    </div>
                  </div>
                  <div className="cw-card-b">
                    <div className="cw-test-row cw-narrow">
                      <label className="cw-search" style={{ flex: 1 }}>
                        <CIcon name="search" size={17} />
                        <input
                          value={testQuery}
                          onChange={(e) => {
                            const value = e.target.value;
                            setTestQuery(value);
                            setTestContactId(null);
                            setTestSuggestOpen(true);
                            setTestPhone(/^[+\d\s-]+$/.test(value.trim()) ? value.trim() : "");
                          }}
                          onFocus={() => setTestSuggestOpen(true)}
                          onBlur={() => window.setTimeout(() => setTestSuggestOpen(false), 150)}
                          placeholder="ابحث باسم أو رقم، أو اكتب +965XXXXXXXX"
                        />
                      </label>
                      <button
                        type="button"
                        className="cw-btn"
                        disabled={!accountId || !templateId || testingSend || testPhone.trim().length < 8}
                        onClick={() => void sendCampaignTest()}
                      >
                        <CIcon name="flask" size={16} />
                        {testingSend ? "جارٍ الإرسال..." : "إرسال اختبار"}
                      </button>
                      {testSuggestOpen && testSuggestions.length > 0 && !testContactId && (
                        <div className="cw-suggest" role="listbox">
                          {testSuggestions.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              role="option"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setTestContactId(item.id);
                                setTestQuery(item.display_name || item.external_address);
                                setTestPhone(item.external_address);
                                setTestSuggestOpen(false);
                              }}
                            >
                              <span className="cw-avatar">{initials(item.display_name || item.external_address)}</span>
                              <span>
                                <b style={{ fontSize: 13 }}>{item.display_name || "—"}</b>{" "}
                                <small className="ltr">{item.external_address}</small>
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {testContact && (
                      <div className="cw-picked cw-narrow">
                        <span className="cw-avatar">{initials(testContact.display_name || testContact.external_address)}</span>
                        <div>
                          <b style={{ fontSize: 13 }}>{testContact.display_name || "—"}</b>
                          <small>
                            <span className="ltr">{testContact.external_address}</span>
                            {selectedContactIdSet.has(testContact.id) ? " · ضمن جمهور الحملة" : ""}
                          </small>
                        </div>
                        <span className={`contacts-wa-status contacts-wa-status-${whatsappStatusTone(testContact.whatsapp_status)} end`}>
                          {formatWhatsAppStatus(testContact)}
                        </span>
                      </div>
                    )}
                    <p className="cw-hint" style={{ marginTop: 10 }}>
                      <CIcon name="info" size={14} />
                      يستخدم نفس القالب والصورة المختارين. تحقق من الصورة والأزرار والروابط على الهاتف.
                    </p>
                  </div>
                </div>

                <div className="cw-card">
                  <div className="cw-card-h">
                    <div>
                      <h3>جاهزية الحملة</h3>
                      <p>تُراجع تلقائياً قبل تفعيل زر الإنشاء.</p>
                    </div>
                  </div>
                  <div className="cw-card-b cw-checklist">
                    {readiness.map((item) => (
                      <div key={item.text} className={`cw-check ${item.tone}`}>
                        <i><CIcon name={item.tone === "ok" ? "check" : item.tone === "warn" ? "alert" : "clock"} size={11} /></i>
                        {item.text}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="cw-notice b">
                  <CIcon name="info" size={17} />
                  <div>
                    <b>ماذا يحدث بعد الضغط؟</b>
                    {sendMode === "schedule" && scheduledAtLocal
                      ? `تُنشأ الحملة وتُجدول لـ ${scheduleLabel}. يمكنك إيقافها أو إلغاؤها من صفحة الحملات قبل موعدها.`
                      : "تُنشأ الحملة ويبدأ الإرسال فور الاعتماد. يمكنك متابعتها أو إيقافها من صفحة الحملات."}{" "}
                    حالة «مكتملة» تعني انتهاء محاولات الإرسال، وليس وصول كل الرسائل؛ تابع التسليم والقراءة من تقرير الحملة.
                  </div>
                </div>
              </div>
              <aside className="cw-rail">
                {renderSummaryCard()}
                {templatePreview && (
                  <div className="cw-card cw-preview">
                    <div className="cw-card-b" style={{ paddingTop: 16 }}>{templatePreview}</div>
                  </div>
                )}
              </aside>
            </div>
          )}

          <div className="cw-card cw-footer">
            <div className="cw-footer-meta">
              {createStep === 1 && (
                <>
                  <span><b>{formatNumber(currentAudienceCount)}</b> عميل محدد</span>
                  <span>المصدر: {audienceSourcesLabel}</span>
                </>
              )}
              {createStep === 2 && (
                <>
                  <span>القالب: <b>{selectedTemplate?.name ?? "—"}</b></span>
                  <span>الجمهور: <b>{formatNumber(currentAudienceCount)}</b></span>
                </>
              )}
              {createStep === 3 && (
                <>
                  <span>العدد النهائي: <b>{formatNumber(sendableAudienceCount)}</b></span>
                  <span>آخر فحص Meta: {preflightAgeLabel}</span>
                </>
              )}
              {createStep === 4 && (
                <>
                  <span>الموعد: <b>{scheduleLabel}</b></span>
                  {!canApprove && <span>تحتاج اعتماد مدير</span>}
                </>
              )}
            </div>
            <div className="cw-footer-actions">
              {createStep > 1 && (
                <button type="button" className="cw-btn" onClick={() => goToStep((createStep - 1) as 1 | 2 | 3 | 4)}>
                  <CIcon name={i18n.dir() === "rtl" ? "chevronRight" : "chevronLeft"} size={16} />
                  السابق
                </button>
              )}
              {createStep < 4 ? (
                <button type="button" className="cw-btn cw-btn-primary" onClick={goWizardNext}>
                  التالي: {WIZARD_STEPS[Math.min(createStep, 3)].title}
                  <CIcon name={i18n.dir() === "rtl" ? "chevronLeft" : "chevronRight"} size={16} />
                </button>
              ) : (
                <button type="submit" form="campaign-create-form" className="cw-btn cw-btn-primary cw-btn-final" disabled={!canSubmit}>
                  <CIcon name="send" size={17} />
                  {sendMode === "schedule"
                    ? `إنشاء وجدولة الحملة (${formatNumber(sendableAudienceCount)})`
                    : `إنشاء وبدء الحملة (${formatNumber(sendableAudienceCount)})`}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {activeTab === "links" && (
        <section className="card admin-table-card">
          <div className="admin-table-header">
            <div>
              <h2>روابط تتبع wa.me</h2>
              <small>رابط قصير يُحسب عليه النقر ثم يُحوّل إلى WhatsApp</small>
            </div>
          </div>

          <form className="stack-form campaigns-actions-grid" style={{ padding: "0 16px" }} onSubmit={(e) => void createTrackedLink(e)}>
            <label className="field-label">
              <span>اسم الرابط</span>
              <input value={linkName} onChange={(e) => setLinkName(e.target.value)} placeholder="عرض رمضان" required />
            </label>
            <label className="field-label">
              <span>رسالة مسبقة (اختياري)</span>
              <input value={linkMessage} onChange={(e) => setLinkMessage(e.target.value)} placeholder="مرحباً، أريد العرض" />
            </label>
            <label className="field-label">
              <span>حساب WhatsApp</span>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">اختر الحساب</option>
                {(accounts.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.verified_name || item.display_phone_number}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              <span>ربط بحملة (اختياري)</span>
              <select value={linkCampaignId} onChange={(e) => setLinkCampaignId(e.target.value)}>
                <option value="">—</option>
                {(campaigns.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="secondary-button" disabled={!linkName.trim() || !accountId}>
              إنشاء رابط
            </button>
          </form>

          {trackedLinks.isLoading && <p className="hint-text" style={{ padding: "12px 16px" }}>جاري تحميل الروابط…</p>}
          {(trackedLinks.data ?? []).length > 0 ? (
            <div className="admin-table-wrap">
              <table className="admin-erp-table">
                <thead>
                  <tr>
                    <th>الاسم</th>
                    <th>نقرات</th>
                    <th>رابط التتبع</th>
                    <th>إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {(trackedLinks.data ?? []).map((item) => {
                    const trackFull = resolvePublicApiUrl(item.track_url);
                    return (
                      <tr key={item.id}>
                        <td><strong>{item.name}</strong></td>
                        <td>{item.click_count.toLocaleString("ar")}</td>
                        <td><code dir="ltr">{trackFull}</code></td>
                        <td>
                          <div className="admin-actions campaign-row-actions">
                            <button type="button" className="secondary-button compact" onClick={() => void copyText(trackFull, "رابط التتبع")}>
                              نسخ التتبع
                            </button>
                            <button type="button" className="secondary-button compact" onClick={() => void copyText(item.wa_me_url, "wa.me")}>
                              نسخ wa.me
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            !trackedLinks.isLoading && <p className="admin-table-empty">لا توجد روابط تتبع بعد.</p>
          )}
        </section>
      )}
    </main>
  );
}
