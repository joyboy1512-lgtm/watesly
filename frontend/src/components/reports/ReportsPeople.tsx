import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LOSS_REASONS, LOSS_REASON_LABELS, STAGE_LABELS, formatDealAmount, type CrmReport } from "../../lib/crmHelpers";
import type { ContactRow } from "../../lib/reportsHelpers";
import { CIcon } from "../campaigns/CampaignIcons";
import { formatDateTime, formatNumber } from "../campaigns/campaignUi";
import {
  ActivityChart,
  Badge,
  Card,
  DataTable,
  Donut,
  Drawer,
  ErrorState,
  HBars,
  Kpi,
  KpiGrid,
  SERIES_COLORS,
  SkeletonBlock,
  StatList,
  type Column
} from "./ReportsKit";
import { contactColumns } from "./ReportsOps";
import { accountTone, useReport, type TimeSeries, type ViewProps, type WhatsappAccount, type WhatsappReport } from "./reportsData";

type CustomersReport = {
  summary: { total_contacts: number; new_contacts: number; with_email: number; with_conversations: number; without_conversations: number };
  by_country: { country_code: string | null; count: number }[];
  recent_contacts: ContactRow[];
};

function countryLabel(code: string | null | undefined, unknown: string) {
  if (!code || code === "—") return unknown;
  try {
    const display = new Intl.DisplayNames([document.documentElement.lang || "ar"], { type: "region" });
    return display.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export function CustomersView({ days }: ViewProps) {
  const { t } = useTranslation();
  const c = (key: string) => t(`reportsUi.contacts.${key}`);
  const report = useReport<CustomersReport>("/reports/customers", { days });
  const s = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  return (
    <div className="rp-view">
      <KpiGrid columns={5}>
        <Kpi icon="users" tone="teal" label={c("total")} value={s?.total_contacts} loading={report.isLoading} />
        <Kpi icon="plus" tone="cyan" label={c("newContacts")} tip={t("reportsUi.overview.newContactsTip")} value={s?.new_contacts} loading={report.isLoading} />
        <Kpi icon="file" tone="purple" label={c("withEmail")} value={s?.with_email} loading={report.isLoading} />
        <Kpi icon="reply" tone="green" label={c("withConversations")} value={s?.with_conversations} loading={report.isLoading} />
        <Kpi icon="user" tone="slate" label={c("withoutConversations")} value={s?.without_conversations} loading={report.isLoading} />
      </KpiGrid>
      <div className="rp-grid rp-grid-side">
        <Card title={c("byCountry")}>
          {report.isLoading ? (
            <SkeletonBlock />
          ) : (
            <HBars
              rows={(report.data?.by_country ?? []).map((item) => ({ key: item.country_code ?? "none", label: countryLabel(item.country_code, c("unknownCountry")), values: [item.count] }))}
              series={[{ label: c("count"), color: SERIES_COLORS.primary }]}
              emptyLabel={t("reportsUi.state.empty")}
            />
          )}
        </Card>
        <Card
          title={c("recent")}
          flush
          actions={
            <Link to="/contacts" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
              <CIcon name="open" size={14} />
              <span className="cmp-btn-text">{c("openContacts")}</span>
            </Link>
          }
        >
          <DataTable
            rows={report.data?.recent_contacts ?? []}
            columns={contactColumns(t)}
            rowKey={(row) => row.id}
            searchText={(row) => `${row.display_name ?? ""} ${row.phone} ${row.email ?? ""}`}
            loading={report.isLoading}
            emptyLabel={t("reportsUi.state.empty")}
          />
        </Card>
      </div>
    </div>
  );
}

type InactivityReport = { inactive_days: number; summary: { never_messaged: number; dormant: number; total_inactive: number }; never_messaged: ContactRow[]; dormant: ContactRow[] };

export function InactivityView({ days }: ViewProps) {
  const { t } = useTranslation();
  const c = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.contacts.${key}`, opts);
  const report = useReport<InactivityReport>("/reports/inactivity", { days });
  const [list, setList] = useState<"dormant" | "never_messaged">("dormant");
  const s = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  return (
    <div className="rp-view">
      <KpiGrid columns={3}>
        <Kpi icon="clock" tone="amber" label={c("dormant")} value={s?.dormant} loading={report.isLoading} onClick={() => setList("dormant")} />
        <Kpi icon="user" tone="slate" label={c("neverMessaged")} value={s?.never_messaged} loading={report.isLoading} onClick={() => setList("never_messaged")} />
        <Kpi icon="users" tone="teal" label={c("totalInactive")} value={s?.total_inactive} loading={report.isLoading} />
      </KpiGrid>
      <Card
        title={list === "dormant" ? c("dormantList", { days: formatNumber(report.data?.inactive_days ?? days) }) : c("neverMessaged")}
        actions={
          <div className="cmp-segmented rp-segmented-sm" role="group">
            <button type="button" className={list === "dormant" ? "is-active" : ""} onClick={() => setList("dormant")}>
              {c("dormant")}
            </button>
            <button type="button" className={list === "never_messaged" ? "is-active" : ""} onClick={() => setList("never_messaged")}>
              {c("neverMessaged")}
            </button>
          </div>
        }
        flush
      >
        <DataTable
          rows={report.data?.[list] ?? []}
          columns={contactColumns(t, { lastMessage: list === "dormant" })}
          rowKey={(row) => row.id}
          searchText={(row) => `${row.display_name ?? ""} ${row.phone} ${row.email ?? ""}`}
          loading={report.isLoading}
          emptyLabel={t("reportsUi.state.empty")}
        />
      </Card>
    </div>
  );
}

type NamesReport = {
  summary: { total_contacts: number; with_name: number; without_name: number; duplicate_name_groups: number };
  duplicate_names: { name: string; count: number }[];
  missing_names: ContactRow[];
};

export function NamesView() {
  const { t } = useTranslation();
  const c = (key: string) => t(`reportsUi.contacts.${key}`);
  const report = useReport<NamesReport>("/reports/names", undefined);
  const [list, setList] = useState<"missing" | "duplicates">("missing");
  const s = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const dupColumns: Column<{ name: string; count: number }>[] = [
    { id: "name", label: c("name"), primary: true, render: (row) => row.name, sort: (row) => row.name },
    { id: "count", label: c("count"), num: true, render: (row) => formatNumber(row.count), sort: (row) => row.count }
  ];
  return (
    <div className="rp-view">
      <KpiGrid columns={3}>
        <Kpi icon="check" tone="green" label={c("withName")} value={s?.with_name} loading={report.isLoading} />
        <Kpi icon="user" tone="amber" label={c("withoutName")} value={s?.without_name} loading={report.isLoading} onClick={() => setList("missing")} />
        <Kpi icon="copy" tone="purple" label={c("duplicateNames")} value={s?.duplicate_name_groups} loading={report.isLoading} onClick={() => setList("duplicates")} />
      </KpiGrid>
      <Card
        title={list === "missing" ? c("missingList") : c("duplicateList")}
        actions={
          <div className="cmp-segmented rp-segmented-sm" role="group">
            <button type="button" className={list === "missing" ? "is-active" : ""} onClick={() => setList("missing")}>
              {c("withoutName")}
            </button>
            <button type="button" className={list === "duplicates" ? "is-active" : ""} onClick={() => setList("duplicates")}>
              {c("duplicateNames")}
            </button>
          </div>
        }
        flush
      >
        {list === "missing" ? (
          <DataTable
            rows={report.data?.missing_names ?? []}
            columns={contactColumns(t)}
            rowKey={(row) => row.id}
            searchText={(row) => `${row.phone} ${row.email ?? ""}`}
            loading={report.isLoading}
            emptyLabel={t("reportsUi.state.emptyNow")}
          />
        ) : (
          <DataTable rows={report.data?.duplicate_names ?? []} columns={dupColumns} rowKey={(row) => row.name} searchText={(row) => row.name} loading={report.isLoading} emptyLabel={t("reportsUi.state.emptyNow")} />
        )}
      </Card>
    </div>
  );
}

type ComplianceReport = {
  summary: { total_contacts: number; marketing_opt_in: number; marketing_opt_out: number; without_email: number; without_name: number; duplicate_phones: number };
  opt_out_contacts: ContactRow[];
  duplicate_phones: { phone: string; count: number }[];
};

export function ComplianceView() {
  const { t } = useTranslation();
  const c = (key: string) => t(`reportsUi.contacts.${key}`);
  const report = useReport<ComplianceReport>("/reports/compliance", undefined);
  const [list, setList] = useState<"optout" | "duplicates">("optout");
  const s = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const unknown = s ? Math.max(0, s.total_contacts - s.marketing_opt_in - s.marketing_opt_out) : 0;
  const dupColumns: Column<{ phone: string; count: number }>[] = [
    { id: "phone", label: c("phone"), primary: true, render: (row) => <span dir="ltr">{row.phone}</span>, sort: (row) => row.phone },
    { id: "count", label: c("count"), num: true, render: (row) => formatNumber(row.count), sort: (row) => row.count }
  ];
  return (
    <div className="rp-view">
      <KpiGrid columns={3}>
        <Kpi icon="users" tone="teal" label={c("total")} value={s?.total_contacts} loading={report.isLoading} />
        <Kpi icon="check" tone="green" label={c("optIn")} value={s?.marketing_opt_in} loading={report.isLoading} />
        <Kpi icon="bellOff" tone="red" label={c("optOut")} value={s?.marketing_opt_out} loading={report.isLoading} onClick={() => setList("optout")} />
        <Kpi icon="file" tone="slate" label={c("withoutEmail")} value={s?.without_email} loading={report.isLoading} />
        <Kpi icon="user" tone="amber" label={c("withoutName")} value={s?.without_name} loading={report.isLoading} />
        <Kpi icon="copy" tone="purple" label={c("duplicatePhones")} value={s?.duplicate_phones} loading={report.isLoading} onClick={() => setList("duplicates")} />
      </KpiGrid>
      <div className="rp-grid rp-grid-side">
        <Card title={c("consentChart")}>
          {report.isLoading ? (
            <SkeletonBlock />
          ) : (
            <Donut
              slices={[
                { key: "in", label: c("optIn"), value: s?.marketing_opt_in ?? 0, color: SERIES_COLORS.good },
                { key: "out", label: c("optOut"), value: s?.marketing_opt_out ?? 0, color: SERIES_COLORS.bad },
                { key: "unknown", label: c("unknownConsent"), value: unknown, color: SERIES_COLORS.muted }
              ]}
              centerLabel={t("reportsUi.tabs.contacts")}
              emptyLabel={t("reportsUi.state.emptyNow")}
            />
          )}
        </Card>
        <Card
          title={list === "optout" ? c("optOutList") : c("duplicatePhonesList")}
          actions={
            <div className="cmp-segmented rp-segmented-sm" role="group">
              <button type="button" className={list === "optout" ? "is-active" : ""} onClick={() => setList("optout")}>
                {c("optOut")}
              </button>
              <button type="button" className={list === "duplicates" ? "is-active" : ""} onClick={() => setList("duplicates")}>
                {c("duplicatePhones")}
              </button>
            </div>
          }
          flush
        >
          {list === "optout" ? (
            <DataTable
              rows={report.data?.opt_out_contacts ?? []}
              columns={contactColumns(t)}
              rowKey={(row) => row.id}
              searchText={(row) => `${row.display_name ?? ""} ${row.phone}`}
              loading={report.isLoading}
              emptyLabel={t("reportsUi.state.emptyNow")}
            />
          ) : (
            <DataTable rows={report.data?.duplicate_phones ?? []} columns={dupColumns} rowKey={(row) => row.phone} searchText={(row) => row.phone} loading={report.isLoading} emptyLabel={t("reportsUi.state.emptyNow")} />
          )}
        </Card>
      </div>
    </div>
  );
}

export function ChannelsView({ days }: ViewProps) {
  const { t } = useTranslation();
  const c = (key: string) => t(`reportsUi.channels.${key}`);
  const report = useReport<WhatsappReport>("/reports/whatsapp", undefined);
  const series = useReport<TimeSeries>("/platform/analytics/time-series", { days });
  const [selected, setSelected] = useState<WhatsappAccount | null>(null);
  const s = report.data?.summary;
  const statusLabel = (status: string) => t(`reportsUi.channels.statusValues.${status.toLowerCase()}`, { defaultValue: status });
  const qualityLabel = (quality: string | null) => (quality ? t(`reportsUi.channels.qualityValues.${quality.toUpperCase()}`, { defaultValue: quality }) : "—");
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;

  const columns: Column<WhatsappAccount>[] = [
    { id: "number", label: c("number"), primary: true, render: (row) => <span dir="ltr">{row.display_phone_number || "—"}</span>, sort: (row) => row.display_phone_number ?? "" },
    { id: "name", label: c("verifiedName"), render: (row) => row.verified_name || "—", sort: (row) => row.verified_name ?? "" },
    { id: "status", label: c("status"), render: (row) => <Badge tone={accountTone(row.status)}>{statusLabel(row.status)}</Badge>, sort: (row) => row.status },
    { id: "quality", label: c("quality"), render: (row) => qualityLabel(row.quality_rating), sort: (row) => row.quality_rating ?? "" },
    { id: "tier", label: c("tier"), render: (row) => row.messaging_limit_tier || "—" },
    { id: "sync", label: c("lastSync"), render: (row) => formatDateTime(row.health_synced_at), sort: (row) => row.health_synced_at ?? "" }
  ];

  return (
    <div className="rp-view">
      <KpiGrid columns={4}>
        <Kpi icon="send" tone="teal" label={c("connected")} value={s?.connected_lines} loading={report.isLoading} />
        <Kpi icon="check" tone="green" label={c("active")} value={s?.active_lines} loading={report.isLoading} />
        <Kpi icon="clock" tone="amber" label={c("pendingTemplates")} value={s?.pending_templates} loading={report.isLoading} />
        <Kpi icon="cancel" tone="red" label={c("rejectedTemplates")} value={s?.rejected_templates} loading={report.isLoading} />
      </KpiGrid>
      <Card
        title={c("accounts")}
        flush
        actions={
          <Link to="/whatsapp-connect" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
            <CIcon name="open" size={14} />
            <span className="cmp-btn-text">{c("manage")}</span>
          </Link>
        }
      >
        <DataTable
          rows={report.data?.accounts ?? []}
          columns={columns}
          rowKey={(row) => row.id}
          searchText={(row) => `${row.display_phone_number ?? ""} ${row.verified_name ?? ""}`}
          onRowClick={setSelected}
          loading={report.isLoading}
          emptyLabel={t("reportsUi.overview.noChannels")}
        />
      </Card>
      <Card title={c("activityAll")} tip={t("reportsUi.overview.activityTip")}>
        {series.isLoading ? (
          <SkeletonBlock />
        ) : series.isError ? (
          <ErrorState error={series.error} onRetry={() => void series.refetch()} />
        ) : (
          <ActivityChart
            points={series.data?.series ?? []}
            series={[
              { key: "inbound", label: t("reportsUi.overview.inbound"), color: SERIES_COLORS.primary },
              { key: "outbound", label: t("reportsUi.overview.outbound"), color: SERIES_COLORS.secondary }
            ]}
            emptyLabel={t("reportsUi.state.empty")}
          />
        )}
      </Card>
      {selected && (
        <Drawer
          title={selected.display_phone_number || "—"}
          subtitle={<Badge tone={accountTone(selected.status)}>{statusLabel(selected.status)}</Badge>}
          icon="send"
          onClose={() => setSelected(null)}
          footer={
            <Link to="/whatsapp-connect" className="cmp-btn cmp-btn-primary">
              <CIcon name="open" size={15} />
              {c("manage")}
            </Link>
          }
        >
          <StatList
            items={[
              { label: c("verifiedName"), value: selected.verified_name || "—" },
              { label: c("quality"), value: qualityLabel(selected.quality_rating) },
              { label: c("tier"), value: selected.messaging_limit_tier || "—" },
              { label: c("lastSync"), value: formatDateTime(selected.health_synced_at) }
            ]}
          />
        </Drawer>
      )}
    </div>
  );
}

export function SalesView() {
  const { t } = useTranslation();
  const s = (key: string) => t(`reportsUi.sales.${key}`);
  const report = useReport<CrmReport>("/reports/crm", undefined);
  const summary = report.data?.summary;
  if (report.isError) return <ErrorState error={report.error} onRetry={() => void report.refetch()} />;
  const columns: Column<CrmReport["top_open"][number]>[] = [
    { id: "deal", label: s("deal"), primary: true, render: (row) => <Link to={`/crm?deal=${row.id}`} className="cmp-link-button">{row.title}</Link>, sort: (row) => row.title },
    { id: "stage", label: s("stage"), render: (row) => STAGE_LABELS[row.stage] ?? row.stage, sort: (row) => row.stage },
    { id: "value", label: s("value"), num: true, render: (row) => formatDealAmount(row), sort: (row) => (row.amount == null ? null : Number(row.amount)) },
    { id: "customer", label: s("customer"), render: (row) => row.contact_name || row.contact_phone || "—" }
  ];
  return (
    <div className="rp-view">
      <KpiGrid columns={5}>
        <Kpi icon="cart" tone="teal" label={s("total")} value={summary?.total} loading={report.isLoading} />
        <Kpi icon="open" tone="blue" label={s("open")} value={summary?.open} loading={report.isLoading} />
        <Kpi icon="check" tone="green" label={s("wonMonth")} value={summary?.won_month} loading={report.isLoading} />
        <Kpi icon="layers" tone="purple" label={s("pipeline")} value={summary ? Number(summary.pipeline_value) : undefined} loading={report.isLoading} />
        <Kpi icon="flag" tone="cyan" label={s("wonValueMonth")} value={summary ? Number(summary.won_value_month) : undefined} loading={report.isLoading} />
      </KpiGrid>
      <div className="rp-grid rp-grid-2">
        <Card title={s("funnel")}>
          <HBars
            rows={(report.data?.funnel ?? []).map((item) => ({ key: item.stage, label: STAGE_LABELS[item.stage as keyof typeof STAGE_LABELS] ?? item.stage, values: [item.count] }))}
            series={[{ label: s("total"), color: SERIES_COLORS.primary }]}
            emptyLabel={t("reportsUi.state.emptyNow")}
          />
        </Card>
        <Card title={s("lossReasons")}>
          <HBars
            rows={LOSS_REASONS.map((reason) => ({ key: reason, label: LOSS_REASON_LABELS[reason], values: [summary?.loss_reasons?.[reason] ?? 0] }))}
            series={[{ label: s("total"), color: SERIES_COLORS.bad }]}
            emptyLabel={t("reportsUi.state.emptyNow")}
          />
        </Card>
      </div>
      <Card
        title={s("topOpen")}
        flush
        actions={
          <Link to="/crm" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
            <CIcon name="open" size={14} />
            <span className="cmp-btn-text">{s("openCrm")}</span>
          </Link>
        }
      >
        <DataTable rows={report.data?.top_open ?? []} columns={columns} rowKey={(row) => row.id} searchText={(row) => `${row.title} ${row.contact_name ?? ""}`} loading={report.isLoading} emptyLabel={t("reportsUi.state.emptyNow")} />
      </Card>
    </div>
  );
}
