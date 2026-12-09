import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { percentChange, resolveRange, type ReportFilters } from "../../lib/reportsHelpers";
import { scopeParams, useReport } from "./reportsData";
import { formatNumber } from "../campaigns/campaignUi";
import { ActivityChart, Card, Drawer, EmptyState, Kpi, KpiGrid, Note, SERIES_COLORS, SkeletonBlock, formatMinutes } from "./ReportsKit";

const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

type CardValue = { value: number | null; previous: number | null; sample?: number; basis: string; sla_minutes?: number };
type FlowSummary = {
  timezone: string;
  cards: { incoming: CardValue; first_response: CardValue; closed: CardValue; sla: CardValue };
  wait: {
    unassigned: number;
    assigned_waiting: number;
    durations: { before_minutes: number | null; before_sample: number; after_minutes: number | null; after_sample: number; basis: string };
  };
};
type Daily = { series: { date: string; opened: number; closed: number }[] };
type HeatCell = { value: number | null; sample: number };
type Heat = { timezone: string; metric: string; matrix: HeatCell[][]; peak: number };
type FlowRecord = {
  conversation_id: string;
  display_name: string | null;
  phone: string;
  status: string;
  assigned: boolean;
  created_at: string | null;
  waiting_minutes: number | null;
};
type Records = { total: number; shown: number; records: FlowRecord[] };

type Drill =
  | { kind: "incoming" | "first_response" | "closed" | "sla" | "wait_unassigned" | "wait_assigned" }
  | { kind: "opened_on" | "closed_on"; date: string }
  | { kind: "cell"; dow: number; hour: number };

function flowParams(filters: ReportFilters, days: number, timeZone: string) {
  return { ...scopeParams(filters, days, timeZone), tz: timeZone };
}

export function ReportFlow({
  days,
  filters,
  timeZone,
  perms,
  analyzeHref,
  analyzeLabel
}: {
  days: number;
  filters: ReportFilters;
  timeZone: string;
  perms: string[];
  analyzeHref?: string;
  analyzeLabel?: string;
}) {
  const { t } = useTranslation();
  const f = (key: string, opts?: Record<string, unknown>) => t(`reportsUi.flow.${key}`, opts);
  const params = useMemo(() => flowParams(filters, days, timeZone), [filters, days, timeZone]);
  const [metric, setMetric] = useState<"volume" | "wait">("volume");
  const [dayMode, setDayMode] = useState<"opened_on" | "closed_on">("opened_on");
  const [drill, setDrill] = useState<Drill | null>(null);
  const summary = useReport<FlowSummary>("/reports/flow/summary", params);
  const daily = useReport<Daily>("/reports/flow/daily", params);
  const heat = useReport<Heat>("/reports/flow/heatmap", { ...params, metric });
  const recordParams = drill
    ? {
        ...params,
        kind: drill.kind,
        ...(drill.kind === "opened_on" || drill.kind === "closed_on" ? { on: drill.date } : {}),
        ...(drill.kind === "cell" ? { dow: drill.dow, hour: drill.hour } : {})
      }
    : undefined;
  const records = useReport<Records>("/reports/flow/records", recordParams, Boolean(drill));
  const cards = summary.data?.cards;
  const range = resolveRange(filters, timeZone);
  const delta = (card?: CardValue) => (filters.compare && card ? percentChange(card.value, card.previous) : undefined);
  const canOpen = perms.includes("conversations.view");
  const minutes = cards?.sla.sla_minutes ?? 15;

  return (
    <div className="rp-flow">
      <KpiGrid columns={4}>
        <Kpi icon="reply" tone="teal" label={f("incoming")} tip={f("incomingTip")} value={cards?.incoming.value} loading={summary.isLoading} delta={delta(cards?.incoming)} onClick={() => setDrill({ kind: "incoming" })} />
        <Kpi icon="clock" tone="purple" label={f("firstResponse")} tip={f("firstResponseTip")} value={cards?.first_response.value ?? undefined} display={formatMinutes} loading={summary.isLoading} delta={delta(cards?.first_response)} inverse onClick={() => setDrill({ kind: "first_response" })} />
        <Kpi icon="check" tone="green" label={f("closed")} tip={f("closedTip")} value={cards?.closed.value} loading={summary.isLoading} delta={delta(cards?.closed)} onClick={() => setDrill({ kind: "closed" })} />
        <Kpi icon="alert" tone="red" label={f("sla")} tip={f("slaTip", { minutes })} value={cards?.sla.value} loading={summary.isLoading} delta={delta(cards?.sla)} inverse onClick={() => setDrill({ kind: "sla" })} />
      </KpiGrid>
      {filters.compare && <p className="rp-muted">{f("compareHint")}</p>}

      <Card
        title={f("chart")}
        tip={f("chartTip", { tz: summary.data?.timezone || timeZone })}
        actions={
          <div className="cmp-segmented">
            <button type="button" className={dayMode === "opened_on" ? "is-active" : ""} onClick={() => setDayMode("opened_on")}>{f("opened")}</button>
            <button type="button" className={dayMode === "closed_on" ? "is-active" : ""} onClick={() => setDayMode("closed_on")}>{f("closedSeries")}</button>
          </div>
        }
      >
        {daily.isLoading ? (
          <SkeletonBlock />
        ) : (
          <ActivityChart
            points={daily.data?.series ?? []}
            series={[
              { key: "opened", label: f("opened"), color: SERIES_COLORS.primary },
              { key: "closed", label: f("closedSeries"), color: SERIES_COLORS.secondary }
            ]}
            emptyLabel={f("empty")}
            onSelectDate={(date) => setDrill({ kind: dayMode, date })}
          />
        )}
      </Card>

      <div className="rp-grid rp-grid-2">
        <Card title={f("waitTitle")} tip={f("waitNote")}>
          {summary.isLoading ? (
            <SkeletonBlock />
          ) : (
            <div className="rp-wait">
              <button type="button" onClick={() => setDrill({ kind: "wait_unassigned" })}>
                <span>{f("waitUnassigned")}</span>
                <strong>{formatNumber(summary.data?.wait.unassigned)}</strong>
              </button>
              <button type="button" onClick={() => setDrill({ kind: "wait_assigned" })}>
                <span>{f("waitAssigned")}</span>
                <strong>{formatNumber(summary.data?.wait.assigned_waiting)}</strong>
              </button>
            </div>
          )}
          {summary.data?.wait.durations.basis === "assignment_event_missing" ? (
            <Note>{f("waitDurationMissing")}</Note>
          ) : (
            <p className="rp-muted">
              {f("waitBefore")}: {formatMinutes(summary.data?.wait.durations.before_minutes)} ({f("waitSample", { count: summary.data?.wait.durations.before_sample ?? 0 })})
              {" · "}
              {f("waitAfter")}: {formatMinutes(summary.data?.wait.durations.after_minutes)} ({f("waitSample", { count: summary.data?.wait.durations.after_sample ?? 0 })})
            </p>
          )}
        </Card>
        <Card
          title={f("heat")}
          tip={f("heatTip", { tz: heat.data?.timezone || timeZone })}
          actions={
            <div className="cmp-segmented">
              <button type="button" className={metric === "volume" ? "is-active" : ""} onClick={() => setMetric("volume")}>{f("volume")}</button>
              <button type="button" className={metric === "wait" ? "is-active" : ""} onClick={() => setMetric("wait")}>{f("wait")}</button>
            </div>
          }
        >
          {heat.isLoading ? (
            <SkeletonBlock />
          ) : (
            <div className="rp-heat" dir="ltr">
              <div className="rp-heat-grid">
                <span />
                {Array.from({ length: 24 }, (_, hour) => (
                  <span key={hour} className="rp-heat-hour">{hour % 3 === 0 ? hour : ""}</span>
                ))}
                {(heat.data?.matrix ?? []).map((row, dow) => (
                  <div key={dow} className="rp-heat-row">
                    <span>{f(`dow.${WEEK[dow]}`)}</span>
                    {row.map((cell, hour) => {
                      const peak = heat.data?.peak || 0;
                      const strength = cell.value == null || peak <= 0 ? 0 : Math.max(0.12, cell.value / peak);
                      return (
                        <button
                          key={hour}
                          type="button"
                          style={{ background: strength ? `color-mix(in srgb, var(--primary) ${Math.round(strength * 100)}%, var(--cmp-soft))` : "var(--cmp-soft)" }}
                          aria-label={f("cell", { day: f(`dow.${WEEK[dow]}`), hour, value: cell.value ?? "—" })}
                          onClick={() => setDrill({ kind: "cell", dow, hour })}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
      {analyzeHref && analyzeLabel && (
        <Link to={analyzeHref} className="rp-crosslink">
          {analyzeLabel}
        </Link>
      )}
      {range.from && range.to && <p className="rp-muted">{f("periodKept", { from: range.from, to: range.to })}</p>}

      {drill && (
        <Drawer title={f(`kinds.${drill.kind}`)} icon="report" onClose={() => setDrill(null)}>
          <p className="rp-muted">{f(`basisText.${drill.kind}`)}</p>
          {records.isLoading ? (
            <SkeletonBlock />
          ) : records.data && records.data.total === 0 ? (
            <EmptyState icon="report" title={f("empty")} />
          ) : (
            <>
              <p className="rp-muted">{f("recordsNote", { shown: records.data?.shown ?? 0, total: records.data?.total ?? 0 })}</p>
              <ul className="rp-record-list">
                {(records.data?.records ?? []).map((row) => (
                  <li key={row.conversation_id}>
                    <div>
                      <strong>{row.display_name || row.phone}</strong>
                      <small dir="ltr">{row.phone}</small>
                    </div>
                    <span>{row.assigned ? f("assigned") : f("unassigned")}</span>
                    <span>{formatMinutes(row.waiting_minutes)}</span>
                    {canOpen ? (
                      <Link to={`/inbox?conversation=${row.conversation_id}`}>{f("openInbox")}</Link>
                    ) : (
                      <small>{f("noPermission")}</small>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Drawer>
      )}
    </div>
  );
}
