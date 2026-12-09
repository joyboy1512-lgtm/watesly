import type { ChangeEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AutomationEdge, AutomationNode } from "../../types/automation";
import { buildFlow, executionOrder, nodeFacts, type FlowStep } from "../../lib/automationFlow";
import { getTemplateHeaderInfo, HEADER_FORMAT_LABELS, HEADER_MEDIA_ACCEPT, MEDIA_ACCEPT, type TemplateComponent } from "../../lib/templateMedia";
import { Badge, Card, DataTable, EmptyState, Kpi, KpiGrid, Note, type Column, type Tone } from "../reports/ReportsKit";
import { formatDateTime } from "../campaigns/campaignUi";

export type RunRow = {
  id: string;
  status: string;
  error_message: string | null;
  current_node_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
};

type Tag = { id: string; name: string };
type Team = { id: string; name: string };
type Template = { id: string; name: string; status: string; components: TemplateComponent[] | null };
type QuickReply = { id: string; title: string; shortcut: string };

const STATUS_TONE: Record<string, Tone> = {
  draft: "gray",
  active: "green",
  paused: "amber",
  archived: "slate",
  queued: "blue",
  running: "blue",
  waiting: "cyan",
  succeeded: "green",
  failed: "red",
  stopped: "amber"
};

const FIELD_KEYS: Record<string, string> = {
  "trigger.text": "triggerText",
  "trigger.from": "triggerFrom",
  "trigger.message_type": "triggerType",
  is_within_business_hours: "withinHours"
};

const OPERATOR_KEYS: Record<string, string> = {
  contains: "contains",
  equals: "equals",
  not_equals: "notEquals",
  starts_with: "startsWith",
  exists: "exists"
};

export function statusTone(status: string): Tone {
  return STATUS_TONE[status] ?? "gray";
}

export function FlowCanvas({
  nodes,
  edges,
  selectedId,
  onSelect
}: {
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();
  const flow = buildFlow(nodes, edges);
  const ranked = new Map(executionOrder(nodes, edges).map((id, index) => [id, index + 1]));

  const factLine = (node: AutomationNode) =>
    nodeFacts(node)
      .slice(0, 3)
      .map((fact) => {
        const value =
          fact.key === "field"
            ? t(`automationUi.fields.${FIELD_KEYS[fact.value] ?? "value"}`, { defaultValue: fact.value })
            : fact.key === "operator"
              ? t(`automationUi.fields.${OPERATOR_KEYS[fact.value] ?? "value"}`, { defaultValue: fact.value })
              : fact.value;
        return `${t(`automationUi.facts.${fact.key}`)}: ${value}`;
      })
      .join(" · ");

  const card = (step: FlowStep) => (
    <button type="button" className={`au-step${selectedId === step.node.id ? " is-on" : ""}`} onClick={() => onSelect(step.node.id)}>
      <span className="au-index">{ranked.get(step.node.id) ?? "–"}</span>
      <span>
        <small>{t(`automationUi.nodes.${step.node.type}`, { defaultValue: step.node.type })}</small>
        <strong>{String(step.node.data.label || step.node.type)}</strong>
        {factLine(step.node) && <em>{factLine(step.node)}</em>}
      </span>
    </button>
  );

  const chain = (step: FlowStep | null): ReactNode[] => {
    const items: ReactNode[] = [];
    let current = step;
    const guard = new Set<string>();
    while (current && !guard.has(current.node.id)) {
      guard.add(current.node.id);
      items.push(<div key={current.node.id}>{card(current)}</div>);
      if (current.yes.length || current.no.length || current.other.length) {
        const hours = current.node.type === "business_hours";
        items.push(
          <div key={`${current.node.id}-branches`} className="au-split">
            <div>
              <span className="au-branch is-yes">{hours ? t("automationUi.branchIn") : t("automationUi.branchYes")}</span>
              {current.yes.length ? <div className="au-chain">{current.yes.flatMap((item) => chain(item))}</div> : <p className="rp-muted">{t("automationUi.noSteps")}</p>}
            </div>
            <div>
              <span className="au-branch is-no">{hours ? t("automationUi.branchOut") : t("automationUi.branchNo")}</span>
              {current.no.length ? <div className="au-chain">{current.no.flatMap((item) => chain(item))}</div> : <p className="rp-muted">{t("automationUi.noSteps")}</p>}
            </div>
          </div>
        );
        if (current.other.length) {
          items.push(
            <div key={`${current.node.id}-other`} className="au-add-grid">
              {current.other.map((item) => (
                <div key={`${item.via}-${item.step.node.id}`}>
                  <span className="au-branch">{item.via}</span>
                  <div className="au-chain">{chain(item.step)}</div>
                </div>
              ))}
            </div>
          );
        }
        break;
      }
      current = current.next;
    }
    return items;
  };

  return (
    <div className="au-editor">
      {flow.root ? <div className="au-chain">{chain(flow.root)}</div> : <p className="rp-muted">{t("automationUi.noSteps")}</p>}
      {flow.unreachable.length > 0 && (
        <div>
          <Note tone="warn">{t("automationUi.unreachable")}</Note>
          <div className="au-chain">
            {flow.unreachable.map((node) => (
              <button key={node.id} type="button" className={`au-step${selectedId === node.id ? " is-on" : ""}`} onClick={() => onSelect(node.id)}>
                <span className="au-index">–</span>
                <span>
                  <small>{t(`automationUi.nodes.${node.type}`, { defaultValue: node.type })}</small>
                  <strong>{String(node.data.label || node.type)}</strong>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function RunLog({
  runs,
  nodes,
  loading
}: {
  runs: RunRow[];
  nodes: AutomationNode[];
  loading?: boolean;
}) {
  const { t } = useTranslation();
  const columns: Column<RunRow>[] = [
    {
      id: "status",
      label: t("automationUi.runs.status"),
      primary: true,
      sort: (row) => row.status,
      render: (row) => <Badge tone={statusTone(row.status)}>{t(`automationUi.runStatus.${row.status}`, { defaultValue: row.status })}</Badge>
    },
    {
      id: "started",
      label: t("automationUi.runs.started"),
      sort: (row) => row.started_at ?? row.created_at,
      render: (row) => formatDateTime(row.started_at ?? row.created_at)
    },
    {
      id: "finished",
      label: t("automationUi.runs.finished"),
      sort: (row) => row.finished_at,
      render: (row) => formatDateTime(row.finished_at)
    },
    {
      id: "reason",
      label: t("automationUi.runs.detail"),
      render: (row) => {
        const reason =
          row.error_message === "Cancellation requested"
            ? t("automationUi.runs.cancel")
            : row.error_message?.trim()
              ? row.error_message
              : null;
        const node = nodes.find((item) => item.id === row.current_node_id);
        const at = row.current_node_id
          ? t("automationUi.runs.atNode", { label: String(node?.data.label || row.current_node_id) })
          : null;
        return (
          <span className="au-run-reason">
            <span>{reason ?? t("automationUi.runs.none")}</span>
            {at && <small>{at}</small>}
          </span>
        );
      }
    }
  ];
  return (
    <Card title={t("automationUi.sections.runs")} flush>
      <Note>{t("automationUi.runs.note")}</Note>
      <DataTable rows={runs} columns={columns} rowKey={(row) => row.id} loading={loading} emptyLabel={t("automationUi.runs.empty")} searchText={(row) => `${row.status} ${row.error_message ?? ""}`} />
    </Card>
  );
}

export function NodeInspector({
  node,
  tags,
  teams,
  quickReplies,
  templates,
  uploading,
  onChange,
  onUpload
}: {
  node: AutomationNode | null;
  tags: Tag[];
  teams: Team[];
  quickReplies: QuickReply[];
  templates: Template[];
  uploading: boolean;
  onChange: (data: Record<string, unknown>) => void;
  onUpload: (event: ChangeEvent<HTMLInputElement>, forTemplateHeader?: boolean) => void;
}) {
  const { t } = useTranslation();
  const f = (key: string) => t(`automationUi.fields.${key}`);
  if (!node) return <p className="rp-muted">{t("automationUi.selectNode")}</p>;
  const value = (key: string) => String(node.data[key] ?? "");
  const approved = templates.filter((item) => item.status === "approved");
  const selectedTemplate = node.type === "send_template" ? approved.find((item) => item.id === value("template_id")) ?? null : null;
  const header = getTemplateHeaderInfo(selectedTemplate?.components);
  const storedOnly = node.type === "http_request" || node.type === "set_lifecycle" || node.type === "collect_input" || node.type === "stop";
  return (
    <div className="au-editor">
      <label className="au-field">
        <span>{f("title")}</span>
        <input value={value("label")} onChange={(event) => onChange({ label: event.target.value })} />
      </label>
      {node.type === "business_hours" && <p className="rp-muted">{f("hoursHint")}</p>}
      {node.type === "condition" && (
        <>
          <label className="au-field">
            <span>{t("automationUi.facts.field")}</span>
            <select value={value("field") || "trigger.text"} onChange={(event) => onChange({ field: event.target.value })}>
              <option value="trigger.text">{f("triggerText")}</option>
              <option value="trigger.from">{f("triggerFrom")}</option>
              <option value="trigger.message_type">{f("triggerType")}</option>
              <option value="is_within_business_hours">{f("withinHours")}</option>
            </select>
          </label>
          <label className="au-field">
            <span>{t("automationUi.facts.operator")}</span>
            <select value={value("operator") || "contains"} onChange={(event) => onChange({ operator: event.target.value })}>
              <option value="contains">{f("contains")}</option>
              <option value="equals">{f("equals")}</option>
              <option value="not_equals">{f("notEquals")}</option>
              <option value="starts_with">{f("startsWith")}</option>
              <option value="exists">{f("exists")}</option>
            </select>
          </label>
          <label className="au-field">
            <span>{t("automationUi.facts.value")}</span>
            <input value={value("value")} onChange={(event) => onChange({ value: event.target.value })} />
          </label>
        </>
      )}
      {node.type === "send_text" && (
        <label className="au-field">
          <span>{f("text")}</span>
          <textarea value={value("text")} onChange={(event) => onChange({ text: event.target.value })} />
        </label>
      )}
      {node.type === "send_quick_reply" && (
        <label className="au-field">
          <span>{f("quickReply")}</span>
          <select value={value("quick_reply_id")} onChange={(event) => onChange({ quick_reply_id: event.target.value })}>
            <option value="">{f("chooseQuickReply")}</option>
            {quickReplies.map((item) => (
              <option key={item.id} value={item.id}>{item.title} ({item.shortcut})</option>
            ))}
          </select>
        </label>
      )}
      {node.type === "send_media" && (
        <>
          <label className="au-field">
            <span>{f("mediaType")}</span>
            <select value={value("media_type") || "image"} onChange={(event) => onChange({ media_type: event.target.value })}>
              <option value="image">{f("image")}</option>
              <option value="video">{f("video")}</option>
              <option value="audio">{f("audio")}</option>
              <option value="document">{f("document")}</option>
            </select>
          </label>
          <label className="au-field">
            <span>{f("upload")}</span>
            <input type="file" accept={MEDIA_ACCEPT} disabled={uploading} onChange={(event) => onUpload(event)} />
            {value("media_url") && <small>{value("filename") || f("uploaded")}</small>}
          </label>
          <label className="au-field">
            <span>{f("mediaUrl")}</span>
            <input value={value("media_url")} dir="ltr" onChange={(event) => onChange({ media_url: event.target.value })} />
          </label>
          <label className="au-field">
            <span>{f("caption")}</span>
            <textarea value={value("caption")} onChange={(event) => onChange({ caption: event.target.value })} />
          </label>
          {value("media_type") === "document" && (
            <label className="au-field">
              <span>{f("filename")}</span>
              <input value={value("filename")} dir="ltr" onChange={(event) => onChange({ filename: event.target.value })} />
            </label>
          )}
        </>
      )}
      {node.type === "send_template" && (
        <>
          <label className="au-field">
            <span>{f("template")}</span>
            <select value={value("template_id")} onChange={(event) => onChange({ template_id: event.target.value, media_url: "", filename: "" })}>
              <option value="">{f("chooseTemplate")}</option>
              {approved.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          {header && (
            <>
              <p className="rp-muted">
                {t(header.mediaUrl ? "automationUi.fields.headerReplace" : "automationUi.fields.headerNeedsFile", {
                  format: HEADER_FORMAT_LABELS[header.format]
                })}
              </p>
              <label className="au-field">
                <span>{f("headerFile")}</span>
                <input type="file" accept={HEADER_MEDIA_ACCEPT} disabled={uploading} onChange={(event) => onUpload(event, true)} />
              </label>
            </>
          )}
        </>
      )}
      {node.type === "add_tag" && (
        <label className="au-field">
          <span>{f("tag")}</span>
          <select value={value("tag_id")} onChange={(event) => onChange({ tag_id: event.target.value })}>
            <option value="">{f("chooseTag")}</option>
            {tags.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      )}
      {node.type === "assign_team" && (
        <label className="au-field">
          <span>{f("team")}</span>
          <select value={value("team_id")} onChange={(event) => onChange({ team_id: event.target.value })}>
            <option value="">{f("chooseTeam")}</option>
            {teams.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      )}
      {node.type === "set_status" && (
        <label className="au-field">
          <span>{f("status")}</span>
          <select value={value("status") || "open"} onChange={(event) => onChange({ status: event.target.value })}>
            <option value="open">{f("open")}</option>
            <option value="pending">{f("pending")}</option>
            <option value="closed">{f("closed")}</option>
          </select>
        </label>
      )}
      {node.type === "delay" && (
        <>
          <label className="au-field">
            <span>{f("seconds")}</span>
            <input type="number" min="0" max="30" value={Number(node.data.seconds ?? 0)} onChange={(event) => onChange({ seconds: Number(event.target.value) })} />
          </label>
          <label className="au-field">
            <span>{f("minutes")}</span>
            <input type="number" min="0" max="1440" value={Number(node.data.minutes ?? 0)} onChange={(event) => onChange({ minutes: Number(event.target.value) })} />
          </label>
        </>
      )}
      {node.type === "send_catalog" && (
        <>
          <label className="au-check">
            <input type="checkbox" checked={node.data.auto_send !== false} onChange={(event) => onChange({ auto_send: event.target.checked })} />
            <span>{f("autoSend")}</span>
          </label>
          <p className="rp-muted">{f("catalogHint")}</p>
        </>
      )}
      {node.type === "ai_reply" && (
        <>
          <label className="au-field">
            <span>{f("replyMode")}</span>
            <select value={value("mode") || "kb_first"} onChange={(event) => onChange({ mode: event.target.value })}>
              <option value="kb_first">{f("kbFirst")}</option>
              <option value="catalog_first">{f("catalogFirst")}</option>
              <option value="combined">{f("combined")}</option>
              <option value="local">{f("local")}</option>
            </select>
          </label>
          <label className="au-check">
            <input type="checkbox" checked={node.data.auto_send !== false} onChange={(event) => onChange({ auto_send: event.target.checked })} />
            <span>{f("autoSendShort")}</span>
          </label>
        </>
      )}
      {node.type === "create_deal" && (
        <>
          <label className="au-field">
            <span>{f("dealTitle")}</span>
            <input value={value("title")} onChange={(event) => onChange({ title: event.target.value })} />
          </label>
          <label className="au-field">
            <span>{f("dealStage")}</span>
            <select value={value("stage") || "lead"} onChange={(event) => onChange({ stage: event.target.value })}>
              <option value="lead">Lead</option>
              <option value="qualified">Qualified</option>
              <option value="proposal">Proposal</option>
              <option value="won">Won</option>
            </select>
          </label>
          <label className="au-field">
            <span>{f("amount")}</span>
            <input type="number" min="0" value={value("amount") || "0"} onChange={(event) => onChange({ amount: event.target.value })} />
          </label>
        </>
      )}
      {node.type === "webhook" && (
        <label className="au-field">
          <span>{f("https")}</span>
          <input value={value("url")} dir="ltr" onChange={(event) => onChange({ url: event.target.value })} />
        </label>
      )}
      {storedOnly && nodeFacts(node).length > 0 && (
        <div>
          <p className="rp-muted">{f("stored")}</p>
          <ul className="au-sim">
            {nodeFacts(node).map((fact) => (
              <li key={fact.key}>{t(`automationUi.facts.${fact.key}`)}: {fact.value}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function StatCards({ total, active, paused, draft }: { total: number; active: number; paused: number; draft: number }) {
  const { t } = useTranslation();
  return (
    <KpiGrid columns={4}>
      <Kpi icon="layers" tone="teal" label={t("automationUi.kpis.total")} value={total} />
      <Kpi icon="play" tone="green" label={t("automationUi.kpis.active")} value={active} />
      <Kpi icon="pause" tone="amber" label={t("automationUi.kpis.paused")} value={paused} />
      <Kpi icon="file" tone="slate" label={t("automationUi.kpis.draft")} value={draft} />
    </KpiGrid>
  );
}

export function EmptyRules() {
  const { t } = useTranslation();
  return <EmptyState icon="layers" title={t("automationUi.emptyTitle")} hint={t("automationUi.emptyHint")} />;
}
