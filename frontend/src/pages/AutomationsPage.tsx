import { ChangeEvent, FormEvent, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { AUTOMATION_TEMPLATES } from "../lib/automationTemplates";
import { ruleFacts } from "../lib/automationFlow";
import { mediaEndpointFromContentType, type TemplateComponent } from "../lib/templateMedia";
import { uploadFile } from "../lib/uploads";
import { toastStore } from "../stores/toast";
import type { Automation, AutomationEdge, AutomationNode } from "../types/automation";
import { CIcon } from "../components/campaigns/CampaignIcons";
import { formatDateTime } from "../components/campaigns/campaignUi";
import { Badge, Card, DataTable, ErrorState, Kpi, KpiGrid, Note, type Column } from "../components/reports/ReportsKit";
import { DeliveryLog, EmptyRules, FlowCanvas, NodeInspector, RunLog, StatCards, statusTone } from "../components/automations/AutomationViews";
import "../components/campaigns/campaigns.css";
import "../components/reports/reports.css";
import "../components/automations/automation.css";

type Organization = { id: string; name: string };
type Tag = { id: string; name: string };
type Team = { id: string; name: string };
type WhatsAppAccount = { id: string; display_phone_number: string; verified_name: string | null };
type Template = { id: string; name: string; status: string; components: TemplateComponent[] | null };
type AutomationRunStep = {
  id: string;
  node_id: string;
  node_type: string;
  status: string;
  error_message: string | null;
  output: Record<string, unknown> | null;
};
type AutomationRun = {
  id: string;
  status: string;
  error_message: string | null;
  current_node_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  steps?: AutomationRunStep[];
};
type AutomationDelivery = {
  attributed: boolean;
  reason?: string;
  sent?: number;
  replied?: number;
  reply_rate?: number | null;
  numbers: Array<{
    to: string;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    replied: number;
    failure_reasons: string[];
  }>;
};
type AutomationStats = {
  total_runs: number;
  by_status: Record<string, number>;
  success_rate: number;
  avg_duration_seconds: number | null;
  last_run_at: string | null;
};
type SimulateResult = {
  steps?: Array<{ node_id: string; node_type: string; label: string; output: Record<string, unknown> }>;
  proposed_reply?: string | null;
  would_create_deal?: boolean;
  would_assign_team?: boolean;
  conflict_note?: string | null;
  validation_ok?: boolean;
  validation_error?: string | null;
};

const TRIGGER_OPTIONS = [
  "message_received",
  "conversation_created",
  "conversation_assigned",
  "conversation_closed",
  "tag_added",
  "button_clicked",
  "lifecycle_changed",
  "manual"
] as const;

const LIFECYCLE_STAGES = ["", "lead", "qualified", "proposal", "won", "customer", "lost", "churned"] as const;

const NODE_GROUPS: { group: string; types: string[] }[] = [
  { group: "conditions", types: ["condition", "business_hours"] },
  { group: "messages", types: ["send_text", "send_quick_reply", "send_media", "send_template", "send_catalog", "ai_reply"] },
  { group: "people", types: ["create_deal", "add_tag", "assign_team", "set_status", "set_lifecycle", "collect_input", "delay", "stop"] },
  { group: "integrations", types: ["webhook", "http_request"] }
];

function makeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function defaultNodeData(type: string, label: string): Record<string, unknown> {
  switch (type) {
    case "condition":
      return { label, field: "trigger.text", operator: "contains", value: "" };
    case "business_hours":
      return { label, use_agent_hours: true };
    case "send_text":
      return { label, text: "" };
    case "send_quick_reply":
      return { label, quick_reply_id: "" };
    case "send_media":
      return { label, media_type: "image", media_url: "", caption: "", filename: "" };
    case "send_template":
      return { label, template_id: "" };
    case "add_tag":
      return { label, tag_id: "" };
    case "assign_team":
      return { label, team_id: "" };
    case "set_status":
      return { label, status: "open" };
    case "delay":
      return { label, seconds: 2 };
    case "webhook":
      return { label, url: "" };
    case "send_catalog":
      return { label, auto_send: true };
    case "ai_reply":
      return { label, mode: "catalog_first", auto_send: true };
    case "create_deal":
      return { label, title: "فرصة من WhatsApp", stage: "lead", amount: "0" };
    case "set_lifecycle":
      return { label, lifecycle_stage: "customer" };
    case "collect_input":
      return { label, prompt_text: "ما اسمك؟", field_key: "name" };
    case "http_request":
      return { label, method: "POST", url: "", body: {} };
    default:
      return { label };
  }
}

export default function AutomationsPage() {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const [screen, setScreen] = useState<"list" | "editor">("list");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [organizationId, setOrganizationId] = useState("");
  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState("message_received");
  const [triggerKeywords, setTriggerKeywords] = useState("");
  const [triggerTagId, setTriggerTagId] = useState("");
  const [triggerButtonId, setTriggerButtonId] = useState("");
  const [triggerLifecycleStage, setTriggerLifecycleStage] = useState("");
  const [nodes, setNodes] = useState<AutomationNode[]>([]);
  const [edges, setEdges] = useState<AutomationEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [testMessage, setTestMessage] = useState("عميل يسأل عن سعر صابون الورد");
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [simulateResult, setSimulateResult] = useState<SimulateResult | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const organizations = useQuery({
    queryKey: ["organizations"],
    queryFn: async () => (await api.get<Organization[]>("/organizations")).data
  });
  const automations = useQuery({
    queryKey: ["automations"],
    queryFn: async () => (await api.get<Automation[]>("/automations")).data
  });
  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: async () => (await api.get<Tag[]>("/inbox-tools/tags")).data
  });
  const teams = useQuery({
    queryKey: ["assignment-teams"],
    queryFn: async () => (await api.get<Team[]>("/assignments/teams")).data
  });
  const accounts = useQuery({
    queryKey: ["whatsapp-accounts"],
    queryFn: async () => (await api.get<WhatsAppAccount[]>("/whatsapp/accounts")).data
  });
  const templates = useQuery({
    queryKey: ["templates"],
    queryFn: async () => (await api.get<Template[]>("/templates")).data
  });
  const quickReplies = useQuery({
    queryKey: ["quick-replies"],
    queryFn: async () => (await api.get<Array<{ id: string; title: string; shortcut: string }>>("/inbox-tools/quick-replies")).data
  });
  const runs = useQuery({
    queryKey: ["automation-runs", selectedId],
    queryFn: async () => (await api.get<AutomationRun[]>(`/automations/${selectedId}/runs`)).data,
    enabled: Boolean(selectedId),
    refetchInterval: (query) => {
      const rows = query.state.data ?? [];
      return rows.some((item) => item.status === "queued" || item.status === "running" || item.status === "waiting") ? 3000 : false;
    }
  });
  const stats = useQuery({
    queryKey: ["automation-stats", selectedId],
    queryFn: async () => (await api.get<AutomationStats>(`/automations/${selectedId}/stats`)).data,
    enabled: Boolean(selectedId)
  });
  const me = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => (await api.get<{ permissions?: string[] }>("/auth/me")).data,
    staleTime: 60_000
  });
  const canEdit = (me.data?.permissions ?? []).includes("automations.edit");
  const delivery = useQuery({
    queryKey: ["automation-delivery", selectedId],
    queryFn: async () => (await api.get<AutomationDelivery>(`/automations/${selectedId}/delivery`)).data,
    enabled: Boolean(selectedId)
  });

  const selectedAutomation = useMemo(
    () => (automations.data ?? []).find((item) => item.id === selectedId) ?? null,
    [automations.data, selectedId]
  );
  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? null;
  const rows = (automations.data ?? []).filter((item) => !statusFilter || item.status === statusFilter);
  const counts = {
    total: automations.data?.length ?? 0,
    active: (automations.data ?? []).filter((item) => item.status === "active").length,
    paused: (automations.data ?? []).filter((item) => item.status === "paused").length,
    draft: (automations.data ?? []).filter((item) => item.status === "draft").length
  };

  function triggerLabel(type: string) {
    return t(`automationUi.triggers.${type}`, { defaultValue: type });
  }

  function describe(item: Automation) {
    const facts = ruleFacts(item);
    const parts = [triggerLabel(facts.trigger)];
    if (facts.keywords.length) parts.push(t("automationUi.summary.keywords", { words: facts.keywords.join(i18n.language.startsWith("ar") ? "، " : ", ") }));
    if (facts.tagId) parts.push(t("automationUi.summary.tag"));
    if (facts.buttonId) parts.push(t("automationUi.summary.button", { id: facts.buttonId }));
    if (facts.stage) parts.push(t("automationUi.summary.stage", { stage: facts.stage }));
    if (facts.labels.length) {
      const steps = facts.labels.join(i18n.language.startsWith("ar") ? "، " : ", ");
      const more = facts.more ? ` ${t("automationUi.summary.more", { count: facts.more })}` : "";
      parts.push(t("automationUi.summary.then", { steps: `${steps}${more}` }));
    }
    return parts.join(" · ");
  }

  async function handleNodeMediaUpload(event: ChangeEvent<HTMLInputElement>, forTemplateHeader = false) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    try {
      const uploaded = await uploadFile(file);
      if (forTemplateHeader) {
        updateSelectedNode({ media_url: uploaded.public_url, filename: uploaded.filename });
      } else {
        const mediaType = mediaEndpointFromContentType(uploaded.content_type) ?? "image";
        updateSelectedNode({ media_url: uploaded.public_url, media_type: mediaType, filename: uploaded.filename });
      }
      toastStore.getState().show(t("automationUi.toast.uploaded"), "success");
    } catch {
      toastStore.getState().show(t("automationUi.toast.uploadFailed"), "error");
      event.target.value = "";
    } finally {
      setUploadingMedia(false);
    }
  }

  function buildTriggerConfig() {
    const config: Record<string, unknown> = {};
    if (triggerKeywords.trim()) {
      config.keywords = triggerKeywords.split(",").map((item) => item.trim()).filter(Boolean);
    }
    if (triggerType === "tag_added" && triggerTagId) config.tag_id = triggerTagId;
    if (triggerType === "button_clicked" && triggerButtonId.trim()) config.button_id = triggerButtonId.trim();
    if (triggerType === "lifecycle_changed" && triggerLifecycleStage.trim()) config.lifecycle_stage = triggerLifecycleStage.trim();
    return config;
  }

  function syncTriggerNode(type: string) {
    setNodes((current) => current.map((node) => (node.type === "trigger" ? { ...node, data: { ...node.data, label: triggerLabel(type) } } : node)));
  }

  function loadAutomation(item: Automation) {
    setScreen("editor");
    setSelectedId(item.id);
    setOrganizationId(item.organization_id);
    setName(item.name);
    setTriggerType(item.trigger_type);
    const keywords = Array.isArray(item.trigger_config?.keywords) ? (item.trigger_config.keywords as string[]).join(", ") : "";
    setTriggerKeywords(keywords);
    setTriggerTagId(String(item.trigger_config?.tag_id ?? ""));
    setTriggerButtonId(String(item.trigger_config?.button_id ?? ""));
    setTriggerLifecycleStage(String(item.trigger_config?.lifecycle_stage ?? item.trigger_config?.stage ?? ""));
    setNodes(item.graph.nodes ?? []);
    setEdges(item.graph.edges ?? []);
    setSelectedNodeId(item.graph.nodes?.[0]?.id ?? null);
    setSimulateResult(null);
    setPublishError(null);
  }

  function newAutomation(templateId?: string) {
    const template = AUTOMATION_TEMPLATES.find((item) => item.id === templateId);
    setScreen("editor");
    setSelectedId(null);
    setName(template ? t(`automationUi.templateNames.${template.id}`, { defaultValue: template.name }) : t("automationUi.newName"));
    setTriggerType(template?.trigger_type ?? "message_received");
    const keywords = Array.isArray(template?.trigger_config?.keywords) ? (template.trigger_config.keywords as string[]).join(", ") : "";
    setTriggerKeywords(keywords);
    setTriggerTagId(String(template?.trigger_config?.tag_id ?? ""));
    setTriggerButtonId(String(template?.trigger_config?.button_id ?? ""));
    setTriggerLifecycleStage(String(template?.trigger_config?.lifecycle_stage ?? template?.trigger_config?.stage ?? ""));
    setNodes(
      template?.graph.nodes ?? [
        { id: "trigger-1", type: "trigger", position: { x: 80, y: 140 }, data: { label: triggerLabel("message_received") } }
      ]
    );
    setEdges(template?.graph.edges ?? []);
    setSelectedNodeId(template?.graph.nodes?.[0]?.id ?? "trigger-1");
    setSimulateResult(null);
    setPublishError(null);
  }

  function addNode(type: string, label: string, conditionBranch?: "true" | "false") {
    const sourceNode = selectedNode ?? nodes[nodes.length - 1];
    const id = makeId(type);
    const node: AutomationNode = {
      id,
      type,
      position: {
        x: sourceNode ? sourceNode.position.x + 220 : 80,
        y: sourceNode ? sourceNode.position.y + (conditionBranch === "false" ? 120 : 0) : 140
      },
      data: defaultNodeData(type, label)
    };
    setNodes((current) => [...current, node]);
    if (sourceNode) {
      const edgeLabel = sourceNode.type === "condition" || sourceNode.type === "business_hours" ? (conditionBranch ?? "true") : "next";
      setEdges((current) => [
        ...current.filter(
          (edge) =>
            !(
              (sourceNode.type === "condition" || sourceNode.type === "business_hours") &&
              edge.source === sourceNode.id &&
              (edge.label ?? edge.source_handle) === edgeLabel
            )
        ),
        {
          id: makeId("edge"),
          source: sourceNode.id,
          target: id,
          label: edgeLabel,
          source_handle: sourceNode.type === "condition" || sourceNode.type === "business_hours" ? edgeLabel : undefined
        }
      ]);
    }
    setSelectedNodeId(id);
  }

  function updateSelectedNode(data: Record<string, unknown>) {
    if (!selectedNodeId) return;
    setNodes((current) => current.map((node) => (node.id === selectedNodeId ? { ...node, data: { ...node.data, ...data } } : node)));
  }

  async function save(event?: FormEvent): Promise<string | null> {
    event?.preventDefault();
    if (!organizationId || !name.trim()) {
      toastStore.getState().show(t("automationUi.toast.needName"), "error");
      return null;
    }
    const graph = { nodes, edges };
    const trigger_config = buildTriggerConfig();
    try {
      if (selectedId) {
        await api.patch(`/automations/${selectedId}`, { name, trigger_type: triggerType, trigger_config, graph });
        await client.invalidateQueries({ queryKey: ["automations"] });
        toastStore.getState().show(t("automationUi.toast.saved"), "success");
        return selectedId;
      }
      const response = await api.post<Automation>("/automations", {
        organization_id: organizationId,
        name,
        description: null,
        trigger_type: triggerType,
        trigger_config,
        graph
      });
      setSelectedId(response.data.id);
      await client.invalidateQueries({ queryKey: ["automations"] });
      toastStore.getState().show(t("automationUi.toast.saved"), "success");
      return response.data.id;
    } catch {
      toastStore.getState().show(t("automationUi.toast.saveFailed"), "error");
      return null;
    }
  }

  async function publish() {
    setPublishError(null);
    try {
      if (!organizationId) {
        setPublishError(t("automationUi.toast.needBranch"));
        return;
      }
      if (!accounts.data?.length) {
        setPublishError(t("automationUi.toast.needChannel"));
        return;
      }
      const automationId = selectedId ?? (await save());
      if (!automationId) return;
      await api.post(`/automations/${automationId}/publish`);
      await client.invalidateQueries({ queryKey: ["automations"] });
      toastStore.getState().show(t("automationUi.toast.published"), "success");
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail || t("automationUi.toast.publishHint");
      setPublishError(String(detail));
      toastStore.getState().show(t("automationUi.toast.publishFailed"), "error");
    }
  }

  async function pauseAutomation() {
    if (!selectedId) return;
    await api.post(`/automations/${selectedId}/pause`);
    await client.invalidateQueries({ queryKey: ["automations"] });
    toastStore.getState().show(t("automationUi.toast.paused"), "success");
  }

  async function simulateDraft() {
    if (!selectedId || !organizationId) {
      setPublishError(t("automationUi.toast.needSave"));
      return;
    }
    const account = accounts.data?.[0];
    setSimulating(true);
    setPublishError(null);
    try {
      const response = await api.post<SimulateResult>(`/automations/${selectedId}/simulate`, {
        trigger_payload: {
          organization_id: organizationId,
          channel_id: organizationId,
          conversation_id: "00000000-0000-0000-0000-000000000001",
          contact_id: "00000000-0000-0000-0000-000000000002",
          whatsapp_account_id: account?.id ?? organizationId,
          from: "96550000000",
          text: testMessage
        }
      });
      setSimulateResult(response.data);
      if (!response.data.validation_ok && response.data.validation_error) {
        setPublishError(t("automationUi.toast.incomplete", { detail: response.data.validation_error }));
      }
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail || t("automationUi.toast.simulateFailed");
      setPublishError(String(detail));
      toastStore.getState().show(t("automationUi.toast.simulateFailed"), "error");
    } finally {
      setSimulating(false);
    }
  }

  async function testRun() {
    if (!selectedId || !organizationId) return;
    const account = accounts.data?.[0];
    try {
      await api.post(`/automations/${selectedId}/test`, {
        trigger_payload: {
          organization_id: organizationId,
          channel_id: organizationId,
          conversation_id: "00000000-0000-0000-0000-000000000001",
          contact_id: "00000000-0000-0000-0000-000000000002",
          whatsapp_account_id: account?.id ?? organizationId,
          from: "96550000000",
          text: testMessage
        }
      });
      await client.invalidateQueries({ queryKey: ["automation-runs", selectedId] });
      await client.invalidateQueries({ queryKey: ["automation-stats", selectedId] });
      toastStore.getState().show(t("automationUi.toast.testStarted"), "success");
    } catch {
      toastStore.getState().show(t("automationUi.toast.testFailed"), "error");
    }
  }

  async function cancelRun(runId: string) {
    try {
      await api.post(`/automations/runs/${runId}/cancel`);
      await client.invalidateQueries({ queryKey: ["automation-runs", selectedId] });
      await client.invalidateQueries({ queryKey: ["automations"] });
      toastStore.getState().show(t("automationUi.toast.cancelled"), "success");
    } catch {
      toastStore.getState().show(t("automationUi.toast.cancelFailed"), "error");
    }
  }

  const columns: Column<Automation>[] = [
    {
      id: "name",
      label: t("automationUi.name"),
      primary: true,
      sort: (row) => row.name,
      render: (row) => (
        <span>
          <strong>{row.name}</strong>
          <small className="rp-muted" style={{ display: "block" }}>{describe(row)}</small>
        </span>
      )
    },
    {
      id: "status",
      label: t("automationUi.runs.status"),
      sort: (row) => row.status,
      render: (row) => <Badge tone={statusTone(row.status)}>{t(`automationUi.status.${row.status}`, { defaultValue: row.status })}</Badge>
    },
    {
      id: "last",
      label: t("automationUi.lastRun"),
      sort: (row) => row.last_run_at ?? "",
      render: (row) => (row.last_run_at ? formatDateTime(row.last_run_at) : t("automationUi.noRun"))
    },
    {
      id: "version",
      label: t("automationUi.versionLabel"),
      num: true,
      sort: (row) => row.version,
      render: (row) => t("automationUi.version", { version: row.version })
    }
  ];

  const channelName = accounts.data?.[0]?.verified_name || accounts.data?.[0]?.display_phone_number || t("automationUi.channelMissing");

  return (
    <main className="page automations-page">
      <div className="cmp-dashboard rp au" dir={i18n.dir()}>
        <header className="cmp-header">
          <div className="cmp-header-text">
            <h1>{t("pages.automations")}</h1>
            <p>{t("automationUi.subtitle")}</p>
          </div>
          <div className="cmp-header-actions">
            <button type="button" className="cmp-btn cmp-btn-ghost" onClick={() => void client.invalidateQueries({ queryKey: ["automations"] })}>
              <CIcon name="refresh" size={16} />
              <span className="cmp-btn-text">{t("automationUi.refresh")}</span>
            </button>
            {screen === "editor" ? (
              <button type="button" className="cmp-btn cmp-btn-ghost" onClick={() => setScreen("list")}>
                <CIcon name={i18n.dir() === "rtl" ? "chevronRight" : "chevronLeft"} size={16} />
                <span className="cmp-btn-text">{t("automationUi.back")}</span>
              </button>
            ) : (
              <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => newAutomation()}>
                <CIcon name="plus" size={16} />
                <span className="cmp-btn-text">{t("automationUi.newRule")}</span>
              </button>
            )}
          </div>
        </header>

        {automations.isError && <ErrorState error={automations.error} onRetry={() => void automations.refetch()} />}

        {screen === "list" && !automations.isError && (
          <>
            <StatCards {...counts} />
            <Card title={t("automationUi.templates")} tip={t("automationUi.templatesHint")}>
              <div className="au-templates">
                {AUTOMATION_TEMPLATES.map((item) => (
                  <button key={item.id} type="button" className="au-template" onClick={() => newAutomation(item.id)}>
                    <strong>{t(`automationUi.templateNames.${item.id}`, { defaultValue: item.name })}</strong>
                    <small>{t(`automationUi.templateDescriptions.${item.id}`, { defaultValue: item.description })}</small>
                  </button>
                ))}
              </div>
            </Card>
            <Card title={t("pages.automations")} flush>
              {!automations.isLoading && rows.length === 0 && !statusFilter ? (
                <EmptyRules />
              ) : (
                <DataTable
                  rows={rows}
                  columns={columns}
                  rowKey={(row) => row.id}
                  onRowClick={loadAutomation}
                  loading={automations.isLoading}
                  emptyLabel={t("automationUi.emptyTitle")}
                  searchText={(row) => `${row.name} ${describe(row)} ${row.status}`}
                  toolbar={
                    <label className="cmp-select">
                      <select value={statusFilter} aria-label={t("automationUi.allStatuses")} onChange={(event) => setStatusFilter(event.target.value)}>
                        <option value="">{t("automationUi.allStatuses")}</option>
                        {(["draft", "active", "paused", "archived"] as const).map((status) => (
                          <option key={status} value={status}>{t(`automationUi.status.${status}`)}</option>
                        ))}
                      </select>
                    </label>
                  }
                />
              )}
            </Card>
          </>
        )}

        {screen === "editor" && (
          <div className="au-editor">
            <div className="au-editor-head">
              <div className="au-identity">
                <div className="au-identity-row">
                  <label className="au-field au-grow">
                    <span>{t("automationUi.name")}</span>
                    <input value={name} aria-label={t("automationUi.name")} onChange={(event) => setName(event.target.value)} />
                  </label>
                  <label className="au-field">
                    <span>{t("automationUi.branch")}</span>
                    <select value={organizationId} aria-label={t("automationUi.branch")} onChange={(event) => setOrganizationId(event.target.value)}>
                      <option value="">{t("automationUi.chooseBranch")}</option>
                      {(organizations.data ?? []).map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="au-meta">
                  <Badge tone={statusTone(selectedAutomation?.status ?? "draft")}>
                    {t(`automationUi.status.${selectedAutomation?.status ?? "draft"}`)}
                  </Badge>
                  <span>{t("automationUi.channel")}: {channelName}</span>
                  {selectedAutomation && <span>{t("automationUi.version", { version: selectedAutomation.version })}</span>}
                  {selectedAutomation?.updated_at && <span>{t("automationUi.updated", { time: formatDateTime(selectedAutomation.updated_at) })}</span>}
                </div>
              </div>
              <div className="au-actions">
                <button type="button" className="cmp-btn" onClick={() => void save()}>{t("automationUi.save")}</button>
                <button type="button" className="cmp-btn" onClick={() => void simulateDraft()} disabled={!selectedId || simulating}>
                  {simulating ? t("automationUi.simulating") : t("automationUi.simulate")}
                </button>
                <button type="button" className="cmp-btn" onClick={() => void testRun()} disabled={!selectedId}>{t("automationUi.testRun")}</button>
                <button type="button" className="cmp-btn" onClick={() => void pauseAutomation()} disabled={!selectedId}>{t("automationUi.pause")}</button>
                <button type="button" className="cmp-btn cmp-btn-primary" onClick={() => void publish()} disabled={!organizationId}>{t("automationUi.publish")}</button>
              </div>
            </div>
            {publishError && <Note tone="warn">{publishError}</Note>}

            <Card title={t("automationUi.sections.event")}>
              <div className="au-identity-row">
                <label className="au-field au-grow">
                  <span>{t("automationUi.sections.event")}</span>
                  <select
                    value={triggerType}
                    onChange={(event) => {
                      setTriggerType(event.target.value);
                      syncTriggerNode(event.target.value);
                    }}
                  >
                    {TRIGGER_OPTIONS.map((item) => (
                      <option key={item} value={item}>{triggerLabel(item)}</option>
                    ))}
                  </select>
                </label>
                <label className="au-field au-grow">
                  <span>{t("automationUi.fields.keywords")}</span>
                  <input value={triggerKeywords} onChange={(event) => setTriggerKeywords(event.target.value)} placeholder="سعر, طلب, price" />
                </label>
              </div>
              {triggerType === "tag_added" && (
                <label className="au-field">
                  <span>{t("automationUi.fields.onTag")}</span>
                  <select value={triggerTagId} onChange={(event) => setTriggerTagId(event.target.value)}>
                    <option value="">{t("automationUi.fields.anyTag")}</option>
                    {(tags.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              )}
              {triggerType === "button_clicked" && (
                <label className="au-field">
                  <span>{t("automationUi.fields.buttonId")}</span>
                  <input value={triggerButtonId} dir="ltr" onChange={(event) => setTriggerButtonId(event.target.value)} />
                </label>
              )}
              {triggerType === "lifecycle_changed" && (
                <label className="au-field">
                  <span>{t("automationUi.fields.targetStage")}</span>
                  <select value={triggerLifecycleStage} onChange={(event) => setTriggerLifecycleStage(event.target.value)}>
                    {LIFECYCLE_STAGES.map((item) => (
                      <option key={item || "any"} value={item}>{item || t("automationUi.fields.anyStage")}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="au-field">
                <span>{t("automationUi.fields.testMessage")}</span>
                <input value={testMessage} onChange={(event) => setTestMessage(event.target.value)} />
              </label>
            </Card>

            <div className="au-layout">
              <div className="au-editor">
                <Card title={t("automationUi.sections.conditions")}>
                  <FlowCanvas nodes={nodes} edges={edges} selectedId={selectedNodeId} onSelect={setSelectedNodeId} />
                </Card>
                <Card title={t("automationUi.add")}>
                  <p className="rp-muted">{t("automationUi.addHint")}</p>
                  <div className="au-add-grid">
                    {NODE_GROUPS.map((group) => (
                      <div key={group.group} className="au-add-group">
                        <strong>{t(`automationUi.groups.${group.group}`)}</strong>
                        <div className="au-pills">
                          {group.types.map((type) => (
                            <button key={type} type="button" className="cmp-btn cmp-btn-sm" onClick={() => addNode(type, t(`automationUi.nodes.${type}`))}>
                              {t(`automationUi.nodes.${type}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {(selectedNode?.type === "condition" || selectedNode?.type === "business_hours") && (
                      <div className="au-pills">
                        <button
                          type="button"
                          className="cmp-btn cmp-btn-sm"
                          onClick={() => addNode("send_text", selectedNode.type === "business_hours" ? t("automationUi.branchIn") : t("automationUi.branchYes"), "true")}
                        >
                          {selectedNode.type === "business_hours" ? `+ ${t("automationUi.branchIn")}` : `+ ${t("automationUi.branchYes")}`}
                        </button>
                        <button
                          type="button"
                          className="cmp-btn cmp-btn-sm"
                          onClick={() => addNode("stop", selectedNode.type === "business_hours" ? t("automationUi.branchOut") : t("automationUi.branchNo"), "false")}
                        >
                          {selectedNode.type === "business_hours" ? `+ ${t("automationUi.branchOut")}` : `+ ${t("automationUi.branchNo")}`}
                        </button>
                      </div>
                    )}
                  </div>
                </Card>
              </div>
              <Card title={t("automationUi.sections.inspector")}>
                <NodeInspector
                  node={selectedNode}
                  tags={tags.data ?? []}
                  teams={teams.data ?? []}
                  quickReplies={quickReplies.data ?? []}
                  templates={templates.data ?? []}
                  uploading={uploadingMedia}
                  onChange={updateSelectedNode}
                  onUpload={(event, header) => void handleNodeMediaUpload(event, header)}
                />
              </Card>
            </div>

            {simulateResult && (
              <Card title={t("automationUi.simulateTitle")}>
                <ol className="au-sim">
                  {(simulateResult.steps ?? []).map((step) => (
                    <li key={step.node_id}>
                      <strong>{step.label}</strong> · {t(`automationUi.nodes.${step.node_type}`, { defaultValue: step.node_type })}
                      {step.output?.preview ? ` — «${String(step.output.preview)}»` : ""}
                      {step.output?.result != null ? ` — ${t("automationUi.conditionResult", { value: String(step.output.result) })}` : ""}
                    </li>
                  ))}
                </ol>
                {simulateResult.proposed_reply && <p>{t("automationUi.proposed", { text: simulateResult.proposed_reply })}</p>}
                {simulateResult.would_create_deal && <p>{t("automationUi.wouldDeal")}</p>}
                {simulateResult.would_assign_team && <p>{t("automationUi.wouldAssign")}</p>}
                {simulateResult.conflict_note && <Note>{simulateResult.conflict_note}</Note>}
              </Card>
            )}

            {selectedId && (
              <>
                <KpiGrid columns={4}>
                  <Kpi icon="layers" tone="teal" label={t("automationUi.stats.total")} value={stats.data?.total_runs} loading={stats.isLoading} />
                  <Kpi icon="check" tone="green" label={t("automationUi.stats.success")} value={stats.isLoading ? undefined : stats.data && stats.data.total_runs > 0 ? stats.data.success_rate : null} loading={stats.isLoading} display={(value) => `${value}%`} />
                  <Kpi icon="clock" tone="blue" label={t("automationUi.stats.duration")} value={stats.data?.avg_duration_seconds ?? null} loading={stats.isLoading} />
                  <Kpi icon="alert" tone="red" label={t("automationUi.stats.failed")} value={stats.data?.by_status.failed ?? 0} loading={stats.isLoading} />
                </KpiGrid>
                <RunLog
                  runs={runs.data ?? []}
                  nodes={nodes}
                  loading={runs.isLoading}
                  canCancel={canEdit}
                  onCancel={(runId) => void cancelRun(runId)}
                />
                <DeliveryLog delivery={delivery.data} loading={delivery.isLoading} />
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
