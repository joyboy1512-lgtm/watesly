import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import type { AnalyticsOverview } from "../../lib/analyticsHelpers";
import type { DocumentedInsight } from "../../lib/analyticsEngine";
import { zoneOffsetHours } from "../../lib/analyticsEngine";
import { campaignAnalyticsApi } from "../campaigns/campaignAnalytics";
import { formatNumber, formatRate } from "../campaigns/campaignUi";
import { Link, useSearchParams } from "react-router-dom";
import { Drawer, Note } from "../reports/ReportsKit";

const MARK_KEY = "watesly.recommendation.v1";

type Mark = { id: string; at: string; metric: string };
type Evidence = { period: string; previous: string; channel: string; team: string; hours: string; sample: string };

function readMark(): Mark | null {
  try {
    const raw = localStorage.getItem(MARK_KEY);
    return raw ? (JSON.parse(raw) as Mark) : null;
  } catch {
    return null;
  }
}

function zonedMidnight(isoDate: string, timeZone: string) {
  const offset = zoneOffsetHours(timeZone, new Date(`${isoDate}T12:00:00Z`));
  const sign = offset >= 0 ? "+" : "-";
  const hours = Math.trunc(Math.abs(offset));
  const minutes = Math.round((Math.abs(offset) - hours) * 60);
  return `${isoDate}T00:00:00${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function addDays(isoDate: string, days: number) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function workspaceDay(isoTime: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(isoTime));
}

export function InsightStrip({
  insights,
  evidence,
  timeZone,
  days,
  channelId,
  teamId,
  memberId
}: {
  insights: DocumentedInsight[];
  evidence: Evidence;
  timeZone: string;
  days: number;
  channelId: string;
  teamId: string;
  memberId: string;
}) {
  const { t } = useTranslation();
  const d = (key: string, opts?: Record<string, unknown>) => t(`analyticsUi.documented.${key}`, opts);
  const [selected, setSelected] = useState<DocumentedInsight | null>(null);
  const [mark, setMark] = useState<Mark | null>(() => readMark());
  const active = selected && mark?.id === selected.id ? mark : null;
  const windows = useMemo(() => {
    if (!active) return null;
    const start = workspaceDay(active.at, timeZone);
    const today = workspaceDay(new Date().toISOString(), timeZone);
    return {
      beforeFrom: addDays(start, -days),
      beforeTo: addDays(start, -1),
      afterFrom: start,
      afterTo: today,
      partial: addDays(start, days - 1) > today
    };
  }, [active, days, timeZone]);

  const scope = (from: string, to: string) => ({
    days,
    date_from: zonedMidnight(from, timeZone),
    date_to: zonedMidnight(addDays(to, 1), timeZone),
    ...(channelId ? { channel_id: channelId } : {}),
    ...(teamId ? { team_id: teamId } : {}),
    ...(memberId ? { membership_id: memberId } : {})
  });
  const before = useQuery({
    queryKey: ["insight-before", windows, channelId, teamId, memberId],
    queryFn: async () => (await api.get<AnalyticsOverview>("/platform/analytics/overview", { params: scope(windows!.beforeFrom, windows!.beforeTo) })).data,
    enabled: Boolean(windows && windows.beforeFrom <= windows.beforeTo)
  });
  const after = useQuery({
    queryKey: ["insight-after", windows, channelId, teamId, memberId],
    queryFn: async () => (await api.get<AnalyticsOverview>("/platform/analytics/overview", { params: scope(windows!.afterFrom, windows!.afterTo) })).data,
    enabled: Boolean(windows && windows.afterFrom <= windows.afterTo)
  });
  const beforeCampaign = useQuery({
    queryKey: ["insight-campaign-before", windows],
    queryFn: ({ signal }) => campaignAnalyticsApi.summary({ archive: "active", date_from: windows!.beforeFrom, date_to: windows!.beforeTo }, signal),
    enabled: Boolean(windows && selected && (selected.metric === "delivery" || selected.metric === "read"))
  });
  const afterCampaign = useQuery({
    queryKey: ["insight-campaign-after", windows],
    queryFn: ({ signal }) => campaignAnalyticsApi.summary({ archive: "active", date_from: windows!.afterFrom, date_to: windows!.afterTo }, signal),
    enabled: Boolean(windows && selected && (selected.metric === "delivery" || selected.metric === "read"))
  });

  const volume = (row?: AnalyticsOverview) => (row ? row.current.messages_inbound + row.current.messages_outbound : null);
  const metricValue = (row?: AnalyticsOverview, summary?: { delivery_rate: number | null; read_rate: number | null; sent: number }) => {
    if (!selected) return null;
    if (selected.metric === "delivery") return summary?.delivery_rate ?? null;
    if (selected.metric === "read") return summary?.read_rate ?? null;
    if (!row) return null;
    const key = selected.metric as keyof AnalyticsOverview["current"];
    return key in row.current ? row.current[key] : null;
  };

  return (
    <section className="rp-flow">
      <h2 className="an-section">{d("title")}</h2>
      {insights.length === 0 ? (
        <p className="rp-muted">{d("empty")}</p>
      ) : (
        <div className="an-questions">
          {insights.map((item) => (
            <button key={item.id} type="button" className={`an-finding is-${item.quality === "partial" ? "warning" : "info"}`} onClick={() => setSelected(item)}>
              <strong>{d(`items.${item.id}.title`, item.params)}</strong>
              <span>{d(`quality.${item.quality}`)} · {d("sample")} {item.sample ?? d("none")}</span>
            </button>
          ))}
        </div>
      )}
      {selected && (
        <Drawer title={d(`items.${selected.id}.title`, selected.params)} icon="report" onClose={() => setSelected(null)}>
          <p>{d(`items.${selected.id}.body`, selected.params)}</p>
          <Note>{selected.factor ? d("possible") : d("recorded")}</Note>
          <ul className="rp-funnel">
            <li><span>{d("period")}</span><strong>{evidence.period}</strong></li>
            <li><span>{d("previous")}</span><strong>{evidence.previous}</strong></li>
            <li><span>{d("channels")}</span><strong>{evidence.channel}</strong></li>
            <li><span>{d("teams")}</span><strong>{evidence.team}</strong></li>
            <li><span>{d("hours")}</span><strong>{evidence.hours}</strong></li>
            <li><span>{d("sample")}</span><strong>{evidence.sample}</strong></li>
          </ul>
          <p><strong>{d("action")}</strong> {d(`items.${selected.id}.action`, selected.params)}</p>
          <p><strong>{d("success")}</strong> {d(`items.${selected.id}.success`, selected.params)}</p>
          {active ? (
            <button
              type="button"
              className="cmp-btn cmp-btn-ghost"
              onClick={() => {
                localStorage.removeItem(MARK_KEY);
                setMark(null);
              }}
            >
              {d("clear")}
            </button>
          ) : (
            <button
              type="button"
              className="cmp-btn cmp-btn-primary"
              onClick={() => {
                const next = { id: selected.id, at: new Date().toISOString(), metric: selected.metric };
                localStorage.setItem(MARK_KEY, JSON.stringify(next));
                setMark(next);
              }}
            >
              {d("mark")}
            </button>
          )}
          {active && windows ? (
            <div className="rp-wait">
              <div>
                <span>{d("before")}</span>
                <strong>{selected.metric === "delivery" || selected.metric === "read" ? formatRate(metricValue(before.data, beforeCampaign.data) as number | null) : formatNumber(metricValue(before.data, beforeCampaign.data) as number | null)}</strong>
                <small>{d("volume")} {formatNumber(volume(before.data) ?? undefined)}</small>
              </div>
              <div>
                <span>{d("after")}</span>
                <strong>{selected.metric === "delivery" || selected.metric === "read" ? formatRate(metricValue(after.data, afterCampaign.data) as number | null) : formatNumber(metricValue(after.data, afterCampaign.data) as number | null)}</strong>
                <small>{d("volume")} {formatNumber(volume(after.data) ?? undefined)}</small>
              </div>
              {windows.partial && <Note>{d("partialWindow")}</Note>}
              <Note>{d("notCause")}</Note>
            </div>
          ) : (
            <Note>{d("noTrack")}</Note>
          )}
        </Drawer>
      )}
    </section>
  );
}

type FocusStep = { key: string; count: number | null; rate: number | null; basis: string; available: boolean };
type FocusFlow = {
  name: string | null;
  metrics: { sent: number; delivered: number; read: number };
  steps: FocusStep[];
  similar: { name: string; sent: number; read_rate: number | null }[];
  similar_reason: string | null;
};

export function CampaignFocus({ id, from, to, days, timeZone }: { id: string; from: string; to: string; days: number; timeZone: string }) {
  const { t } = useTranslation();
  const f = (key: string, opts?: Record<string, unknown>) => t(`analyticsUi.focus.${key}`, opts);
  const flow = useQuery({
    queryKey: ["campaign-focus", id, from, to, days],
    queryFn: async () =>
      (
        await api.get<FocusFlow>("/reports/flow/campaign", {
          params: {
            campaign_id: id,
            days,
            ...(from && to ? { date_from: zonedMidnight(from, timeZone), date_to: zonedMidnight(addDays(to, 1), timeZone) } : {})
          }
        })
      ).data
  });
  const [params] = useSearchParams();
  const back = new URLSearchParams({ tab: "campaigns", view: "results", campaign: id });
  if (from) back.set("from", from);
  if (to) back.set("to", to);
  const line = params.get("wa");
  if (line) back.set("wa", line);
  const read = flow.data && flow.data.metrics.delivered > 0 ? Math.round((flow.data.metrics.read / flow.data.metrics.delivered) * 1000) / 10 : null;
  const weaker = (flow.data?.similar ?? []).some((item) => item.read_rate != null && read != null && item.read_rate < read);
  return (
    <section className="rp-flow">
      <h2 className="an-section">{f("title")}{flow.data?.name ? `: ${flow.data.name}` : ""}</h2>
      <Note>{f("replyMissing")}</Note>
      <p className="rp-muted">{f("kept")}</p>
      <Link to={`/reports?${back.toString()}`} className="cmp-link-button">{f("back")}</Link>
      {flow.isError ? (
        <Note tone="warn">{f("similarMissing")}</Note>
      ) : (
        <ol className="rp-funnel">
          {(flow.data?.steps ?? []).map((step) => (
            <li key={step.key}>
              <span>{t(`reportsUi.flow.steps.${step.key}`)}</span>
              <strong>{step.available ? formatNumber(step.count) : t("reportsUi.flow.unavailable")}</strong>
              {step.rate != null && <small>{formatRate(step.rate)}</small>}
            </li>
          ))}
        </ol>
      )}
      {flow.data?.similar.length ? (
        <>
          <p className="rp-muted">{f("similar")}</p>
          <ul className="rp-funnel">
            {flow.data.similar.map((item) => (
              <li key={item.name}>
                <span>{item.name}</span>
                <small>{formatNumber(item.sent)} · {formatRate(item.read_rate)}</small>
              </li>
            ))}
          </ul>
          <Note>{weaker ? f("notWeak") : f("weak")}</Note>
        </>
      ) : (
        <Note>{f("similarMissing")}</Note>
      )}
    </section>
  );
}
