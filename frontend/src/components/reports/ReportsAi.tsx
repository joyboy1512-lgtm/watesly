import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { CIcon } from "../campaigns/CampaignIcons";
import { formatDateTime, formatNumber } from "../campaigns/campaignUi";
import { Badge, Card, DataTable, Drawer, ErrorState, HBars, Kpi, KpiGrid, Note, SERIES_COLORS, StatList, formatPercent, type Column } from "./ReportsKit";
import { useReport, type ViewProps } from "./reportsData";

type AiMetrics = {
  days: number;
  total: number;
  by_outcome: Record<string, number>;
  suggest_count: number;
  auto_reply_count: number;
  escalate_count: number;
  skip_count: number;
  fail_count: number;
  unresolved_count: number;
};

type AiEvent = {
  id: string;
  conversation_id: string | null;
  created_at: string | null;
  source: string;
  outcome: string;
  reason_code: string | null;
  reason_text: string | null;
  query_text: string | null;
  suggestion: string | null;
  engine: string | null;
};

const OUTCOME_TONE: Record<string, "green" | "blue" | "amber" | "gray" | "red" | "slate"> = {
  auto_customer: "green",
  suggest_staff: "blue",
  escalate: "amber",
  skip: "gray",
  fail: "red",
  unresolved: "slate"
};

export function AiView({ days }: ViewProps) {
  const { t } = useTranslation();
  const a = (key: string) => t(`reportsUi.ai.${key}`);
  const outcomeLabel = (value: string) => t(`reportsUi.ai.outcomeValues.${value}`, { defaultValue: value });
  const metrics = useReport<AiMetrics>("/knowledge/ai/metrics", { days: Math.min(Math.max(days, 1), 365) });
  const activity = useReport<AiEvent[]>("/knowledge/ai/activity", { source: "live", limit: 100 });
  const [selected, setSelected] = useState<AiEvent | null>(null);
  const m = metrics.data;
  if (metrics.isError) return <ErrorState error={metrics.error} onRetry={() => void metrics.refetch()} />;

  const columns: Column<AiEvent>[] = [
    { id: "at", label: a("at"), primary: true, render: (row) => formatDateTime(row.created_at), sort: (row) => row.created_at ?? "" },
    { id: "outcome", label: a("outcome"), render: (row) => <Badge tone={OUTCOME_TONE[row.outcome] ?? "slate"}>{outcomeLabel(row.outcome)}</Badge>, sort: (row) => row.outcome },
    { id: "query", label: a("query"), render: (row) => <span className="rp-clip">{row.query_text || "—"}</span> },
    { id: "reason", label: a("reason"), render: (row) => <span className="rp-clip">{row.reason_text || row.reason_code || "—"}</span> },
    { id: "engine", label: a("engine"), render: (row) => row.engine || "—" }
  ];

  return (
    <div className="rp-view">
      <KpiGrid columns={4}>
        <Kpi icon="layers" tone="teal" label={a("total")} tip={a("totalTip")} value={m?.total} loading={metrics.isLoading} />
        <Kpi icon="reply" tone="green" label={a("autoReply")} value={m?.auto_reply_count} loading={metrics.isLoading} />
        <Kpi icon="user" tone="blue" label={a("suggest")} value={m?.suggest_count} loading={metrics.isLoading} />
        <Kpi icon="users" tone="amber" label={a("escalate")} value={m?.escalate_count} loading={metrics.isLoading} />
        <Kpi icon="alert" tone="red" label={a("fail")} value={m?.fail_count} loading={metrics.isLoading} />
        <Kpi icon="cancel" tone="gray" label={a("skip")} value={m?.skip_count} loading={metrics.isLoading} />
        <Kpi icon="info" tone="slate" label={a("unresolved")} value={m?.unresolved_count} loading={metrics.isLoading} />
      </KpiGrid>
      <Note>{a("costNote")}</Note>
      <div className="rp-grid rp-grid-side">
        <Card title={a("outcomes")}>
          <HBars
            rows={Object.entries(m?.by_outcome ?? {})
              .sort((x, y) => y[1] - x[1])
              .map(([key, value]) => ({ key, label: outcomeLabel(key), values: [value] }))}
            series={[{ label: a("total"), color: SERIES_COLORS.primary }]}
            emptyLabel={t("reportsUi.state.empty")}
          />
        </Card>
        <Card
          title={a("activity")}
          flush
          actions={
            <Link to="/ai" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
              <CIcon name="open" size={14} />
              <span className="cmp-btn-text">{a("openAi")}</span>
            </Link>
          }
        >
          {activity.isError ? (
            <ErrorState error={activity.error} onRetry={() => void activity.refetch()} />
          ) : (
            <DataTable
              rows={activity.data ?? []}
              columns={columns}
              rowKey={(row) => row.id}
              searchText={(row) => `${row.query_text ?? ""} ${row.reason_text ?? ""} ${outcomeLabel(row.outcome)}`}
              onRowClick={setSelected}
              loading={activity.isLoading}
              emptyLabel={t("reportsUi.state.emptyNow")}
            />
          )}
        </Card>
      </div>
      {selected && (
        <Drawer
          title={outcomeLabel(selected.outcome)}
          subtitle={<span>{formatDateTime(selected.created_at)}</span>}
          icon="layers"
          onClose={() => setSelected(null)}
          footer={
            selected.conversation_id ? (
              <Link to={`/inbox?conversation=${selected.conversation_id}`} className="cmp-btn cmp-btn-primary">
                <CIcon name="open" size={15} />
                {t("reportsUi.conversations.openInbox")}
              </Link>
            ) : undefined
          }
        >
          <StatList
            items={[
              { label: a("query"), value: selected.query_text || "—" },
              { label: a("reason"), value: selected.reason_text || selected.reason_code || "—" },
              { label: a("engine"), value: selected.engine || "—" }
            ]}
          />
          {selected.suggestion && (
            <section className="cmp-drawer-section">
              <h4>{a("suggest")}</h4>
              <p className="rp-pre">{selected.suggestion}</p>
            </section>
          )}
        </Drawer>
      )}
    </div>
  );
}

type AutomationsReport = {
  summary: { automations: number; total_runs: number; succeeded: number; failed: number; success_rate: number | null };
  automations: { id: string; name: string; status: string; trigger_type: string; runs: number; succeeded: number; failed: number; success_rate: number | null }[];
};

export function AutomationsView({ days }: ViewProps) {
  const { t } = useTranslation();
  const a = (key: string) => t(`reportsUi.ai.automations.${key}`);
  const report = useReport<AutomationsReport>("/reports/automations", { days });
  const s = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const columns: Column<AutomationsReport["automations"][number]>[] = [
    { id: "name", label: a("name"), primary: true, render: (row) => row.name, sort: (row) => row.name },
    { id: "status", label: a("status"), render: (row) => <Badge tone={row.status === "active" || row.status === "published" ? "green" : "slate"}>{row.status}</Badge>, sort: (row) => row.status },
    { id: "trigger", label: a("trigger"), render: (row) => <code dir="ltr">{row.trigger_type}</code> },
    { id: "runs", label: a("runs"), num: true, render: (row) => formatNumber(row.runs), sort: (row) => row.runs },
    { id: "ok", label: a("succeeded"), num: true, render: (row) => formatNumber(row.succeeded), sort: (row) => row.succeeded },
    { id: "failed", label: a("failed"), num: true, render: (row) => formatNumber(row.failed), sort: (row) => row.failed },
    { id: "rate", label: a("successRate"), num: true, render: (row) => formatPercent(row.success_rate), sort: (row) => row.success_rate }
  ];
  return (
    <div className="rp-view">
      <KpiGrid columns={5}>
        <Kpi icon="layers" tone="teal" label={a("count")} value={s?.automations} loading={report.isLoading} />
        <Kpi icon="play" tone="blue" label={a("runs")} value={s?.total_runs} loading={report.isLoading} />
        <Kpi icon="check" tone="green" label={a("succeeded")} value={s?.succeeded} loading={report.isLoading} />
        <Kpi icon="alert" tone="red" label={a("failed")} value={s?.failed} loading={report.isLoading} />
        <Kpi icon="checks" tone="cyan" label={a("successRate")} value={s ? s.success_rate : undefined} display={formatPercent} loading={report.isLoading} />
      </KpiGrid>
      <div className="rp-grid rp-grid-side">
        <Card title={a("chart")}>
          <HBars
            rows={(report.data?.automations ?? []).map((row) => ({ key: row.id, label: row.name, values: [row.succeeded, row.failed] }))}
            series={[
              { label: a("succeeded"), color: SERIES_COLORS.good },
              { label: a("failed"), color: SERIES_COLORS.bad }
            ]}
            emptyLabel={t("reportsUi.state.empty")}
          />
        </Card>
        <Card
          title={t("reportsUi.views.automations")}
          flush
          actions={
            <Link to="/automations" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
              <CIcon name="open" size={14} />
              <span className="cmp-btn-text">{a("open")}</span>
            </Link>
          }
        >
          <DataTable rows={report.data?.automations ?? []} columns={columns} rowKey={(row) => row.id} searchText={(row) => `${row.name} ${row.trigger_type}`} loading={report.isLoading} emptyLabel={t("reportsUi.state.empty")} />
        </Card>
      </div>
    </div>
  );
}

type UsageReport = {
  summary: { total: number; unused: number; total_usage: number };
  top_used: { id: string; shortcut?: string; title: string; category: string; usage_count: number }[];
  by_category: { category: string; count: number }[];
};

function UsageView({ path, kind }: { path: string; kind: "quick" | "knowledge" }) {
  const { t } = useTranslation();
  const q = (key: string) => t(`reportsUi.ai.${kind}.${key}`);
  const report = useReport<UsageReport>(path, undefined);
  const s = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const columns: Column<UsageReport["top_used"][number]>[] = [
    ...(kind === "quick" ? [{ id: "shortcut", label: t("reportsUi.ai.quick.shortcut"), render: (row: UsageReport["top_used"][number]) => <code dir="ltr">{row.shortcut}</code> }] : []),
    { id: "title", label: t("reportsUi.ai.quick.title"), primary: true, render: (row) => row.title, sort: (row) => row.title },
    { id: "category", label: t("reportsUi.ai.quick.category"), render: (row) => row.category || "—", sort: (row) => row.category },
    { id: "uses", label: t("reportsUi.ai.quick.uses"), num: true, render: (row) => formatNumber(row.usage_count), sort: (row) => row.usage_count }
  ];
  return (
    <div className="rp-view">
      <KpiGrid columns={3}>
        <Kpi icon="file" tone="teal" label={q("total")} value={s?.total} loading={report.isLoading} />
        <Kpi icon="cancel" tone="slate" label={q("unused")} value={s?.unused} loading={report.isLoading} />
        <Kpi icon="reply" tone="green" label={q("usage")} value={s?.total_usage} loading={report.isLoading} />
      </KpiGrid>
      <div className="rp-grid rp-grid-side">
        <Card title={q("byCategory")}>
          <HBars
            rows={(report.data?.by_category ?? []).map((item) => ({ key: item.category, label: item.category || "—", values: [item.count] }))}
            series={[{ label: q("total"), color: SERIES_COLORS.primary }]}
            emptyLabel={t("reportsUi.state.emptyNow")}
          />
        </Card>
        <Card title={q("topUsed")} flush>
          <DataTable rows={report.data?.top_used ?? []} columns={columns} rowKey={(row) => row.id} searchText={(row) => `${row.title} ${row.shortcut ?? ""} ${row.category}`} loading={report.isLoading} emptyLabel={t("reportsUi.state.emptyNow")} />
        </Card>
      </div>
    </div>
  );
}

export function QuickRepliesView() {
  return <UsageView path="/reports/quick-replies" kind="quick" />;
}

export function KnowledgeView() {
  return <UsageView path="/reports/knowledge" kind="knowledge" />;
}

type CatalogItem = { id: string; name: string; product_type: string; price: string | null; price_type: string };
type CatalogReport = {
  summary: { total: number; products: number; services: number; without_price: number; without_description: number; without_image: number };
  without_image: CatalogItem[];
  without_price: CatalogItem[];
  without_description: CatalogItem[];
};

export function CatalogView() {
  const { t } = useTranslation();
  const c = (key: string) => t(`reportsUi.ai.catalog.${key}`);
  const report = useReport<CatalogReport>("/reports/catalog", undefined);
  const [list, setList] = useState<"without_image" | "without_price" | "without_description">("without_image");
  const s = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const columns: Column<CatalogItem>[] = [
    { id: "name", label: c("name"), primary: true, render: (row) => row.name, sort: (row) => row.name },
    { id: "type", label: c("type"), render: (row) => (row.product_type === "service" ? c("service") : c("product")), sort: (row) => row.product_type },
    { id: "price", label: c("price"), num: true, render: (row) => row.price || "—" },
    { id: "priceType", label: c("priceType"), render: (row) => row.price_type || "—" }
  ];
  const lists = [
    { key: "without_image", label: c("withoutImage") },
    { key: "without_price", label: c("withoutPrice") },
    { key: "without_description", label: c("withoutDescription") }
  ] as const;
  return (
    <div className="rp-view">
      <KpiGrid columns={6}>
        <Kpi icon="cart" tone="teal" label={c("total")} value={s?.total} loading={report.isLoading} />
        <Kpi icon="layers" tone="blue" label={c("products")} value={s?.products} loading={report.isLoading} />
        <Kpi icon="user" tone="purple" label={c("services")} value={s?.services} loading={report.isLoading} />
        <Kpi icon="alert" tone="amber" label={c("withoutPrice")} value={s?.without_price} loading={report.isLoading} onClick={() => setList("without_price")} />
        <Kpi icon="image" tone="red" label={c("withoutImage")} value={s?.without_image} loading={report.isLoading} onClick={() => setList("without_image")} />
        <Kpi icon="file" tone="slate" label={c("withoutDescription")} value={s?.without_description} loading={report.isLoading} onClick={() => setList("without_description")} />
      </KpiGrid>
      <Card
        title={lists.find((item) => item.key === list)?.label}
        flush
        actions={
          <div className="cmp-segmented rp-segmented-sm" role="group">
            {lists.map((item) => (
              <button key={item.key} type="button" className={list === item.key ? "is-active" : ""} onClick={() => setList(item.key)}>
                {item.label}
              </button>
            ))}
          </div>
        }
      >
        <DataTable rows={report.data?.[list] ?? []} columns={columns} rowKey={(row) => row.id} searchText={(row) => row.name} loading={report.isLoading} emptyLabel={t("reportsUi.state.emptyNow")} />
      </Card>
    </div>
  );
}
