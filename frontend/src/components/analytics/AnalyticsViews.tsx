import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { formatDeliveryRate, formatReadRate } from "../../lib/campaignHelpers";
import {
  DAY_LABELS,
  STAGE_LABELS,
  type AgentRow,
  type AnalyticsInsight,
  type AnalyticsOverview,
  type AnalyticsDepth,
  type CampaignAnalytics
} from "../../lib/analyticsHelpers";
import type { Anomaly, CampaignSample, ChangeRow, Finding, FunnelStep, PeakWindow, VolumeForecast } from "../../lib/analyticsEngine";
import type { CtwaDashboard } from "../../lib/growthFeatures";
import { CIcon } from "../campaigns/CampaignIcons";
import { formatNumber } from "../campaigns/campaignUi";
import { ActivityChart, Card, Delta, ErrorState, HBars, Kpi, KpiGrid, Note, StatList, formatMinutes, formatPercent } from "../reports/ReportsKit";
import type { WhatsappAccount } from "../reports/reportsData";

export function FindingButton({ finding, onOpen }: { finding: Finding; onOpen: (finding: Finding) => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className={`an-finding is-${finding.severity}`} onClick={() => onOpen(finding)}>
      <strong>{t(`analyticsUi.findings.${finding.titleKey}.title`, finding.params)}</strong>
      <span>{t(`analyticsUi.findings.${finding.titleKey}.body`, finding.params)}</span>
    </button>
  );
}

export function OverviewView({
  overview,
  loading,
  error,
  onRetry,
  changes,
  findings,
  onOpen
}: {
  overview?: AnalyticsOverview;
  loading: boolean;
  error?: unknown;
  onRetry: () => void;
  changes: ChangeRow[];
  findings: Finding[];
  onOpen: (finding: Finding) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const a = (key: string, opts?: Record<string, unknown>) => t(`analyticsUi.${key}`, opts);
  const live = overview?.live;
  const actions = findings.filter((item) => item.action).slice(0, 3);
  const shown = new Set(actions.map((item) => item.id));
  const factors = findings.filter((item) => (item.factor || item.severity === "success") && !shown.has(item.id)).slice(0, 4);
  if (error && !overview) return <ErrorState error={error} onRetry={onRetry} />;
  return (
    <div className="rp-view">
      <h2 className="an-section">{a("live")}</h2>
      <KpiGrid columns={4}>
        <Kpi icon="reply" tone="teal" label={a("now.open")} value={live?.open_conversations} loading={loading} onClick={() => navigate("/inbox?filter=all")} />
        <Kpi icon="clock" tone="amber" label={a("now.waiting")} value={live?.waiting_team_reply} loading={loading} onClick={() => navigate("/inbox?filter=waiting&needs_reply=1")} />
        <Kpi icon="send" tone="blue" label={a("now.today")} value={live?.messages_today} loading={loading} />
        <Kpi icon="alert" tone="red" label={a("now.breaches")} value={overview?.sla.sla_breaches_open} loading={loading} onClick={() => navigate("/inbox?filter=waiting&needs_reply=1&sla_breached=1")} />
      </KpiGrid>
      <p className="rp-muted">{t("analytics.slaHint")}</p>
      <div className="an-questions">
        <Card title={a("questions.changed")}>
          {changes.length === 0 && loading ? (
            <span className="cmp-skel cmp-skel-line" />
          ) : (
            <ul className="an-changes">
              {changes.map((row) => (
                <li key={row.key}>
                  <span>{t(`analyticsUi.metrics.${row.key}`)}</span>
                  <strong>{formatNumber(row.current)}</strong>
                  {row.direction === "new" ? <small>{a("change.firstPeriod")}</small> : <Delta value={row.change} />}
                </li>
              ))}
            </ul>
          )}
          {!loading && changes.every((row) => row.direction === "flat") && <p className="rp-muted">{a("emptyQuestion.changed")}</p>}
        </Card>
        <Card title={a("questions.why")}>
          {factors.length ? factors.map((item) => <FindingButton key={item.id} finding={item} onOpen={onOpen} />) : <p className="rp-muted">{a("emptyQuestion.why")}</p>}
        </Card>
        <Card title={a("questions.action")}>
          {actions.length ? actions.map((item) => <FindingButton key={item.id} finding={item} onOpen={onOpen} />) : <p className="rp-muted">{a("emptyQuestion.action")}</p>}
        </Card>
      </div>
    </div>
  );
}

export function CustomersView({
  steps,
  engagement,
  inactive,
  purchases,
  loading
}: {
  steps: FunnelStep[];
  engagement?: { two_way_engaged: number; waiting_team_reply: number; waiting_customer_reply: number; no_interaction: number };
  inactive?: { dormant: number; never_messaged: number };
  purchases?: AnalyticsDepth["purchases"];
  loading: boolean;
}) {
  const { t } = useTranslation();
  const c = (key: string) => t(`analyticsUi.customers.${key}`);
  const biggest = [...steps].filter((step) => step.rateFromPrevious != null).sort((a, b) => (a.rateFromPrevious ?? 100) - (b.rateFromPrevious ?? 100))[0];
  return (
    <div className="rp-view">
      <Card title={c("drop")} tip={c("dropHint")}>
        <ol className="an-funnel">
          {steps.map((step) => (
            <li key={step.stage} className={biggest?.stage === step.stage && step.rateFromPrevious === 0 ? "is-stop" : ""}>
              <span>{t(`analyticsUi.funnel.${step.stage}`, { defaultValue: step.stage })}</span>
              <strong>{loading ? "…" : formatNumber(step.count)}</strong>
              {step.rateFromPrevious != null && (
                <small>
                  {formatPercent(step.rateFromPrevious)} {t("analyticsUi.funnel.step")}
                </small>
              )}
            </li>
          ))}
        </ol>
      </Card>
      <div className="rp-grid rp-grid-2">
        <Card title={c("engagement")}>
          <StatList
            items={[
              { label: c("twoWay"), value: formatNumber(engagement?.two_way_engaged) },
              { label: c("waitingTeam"), value: formatNumber(engagement?.waiting_team_reply) },
              { label: c("waitingCustomer"), value: formatNumber(engagement?.waiting_customer_reply) },
              { label: c("noInteraction"), value: formatNumber(engagement?.no_interaction) }
            ]}
          />
        </Card>
        <Card title={c("inactive")}>
          <StatList
            items={[
              { label: c("dormant"), value: formatNumber(inactive?.dormant) },
              { label: c("never"), value: formatNumber(inactive?.never_messaged) }
            ]}
          />
          <p className="rp-muted">{c("suggestBody")}</p>
          <Link to="/contacts" className="cmp-btn cmp-btn-sm cmp-btn-ghost">
            {c("openContacts")}
          </Link>
        </Card>
      </div>
      <Note>{purchases?.available ? c("rfmReady") : c("rfm")}</Note>
      {purchases?.available && (
        <Card title={`${formatNumber(purchases.orders)} · ${formatNumber(purchases.value)} ${purchases.currency ?? ""}`}>
          <StatList
            items={purchases.segments.map((segment) => ({
              label: t(`analyticsUi.customers.segments.${segment.code}`, { defaultValue: segment.code }),
              value: formatNumber(segment.contacts)
            }))}
          />
        </Card>
      )}
    </div>
  );
}

export function CampaignsView({
  sent,
  delivery,
  read,
  failed,
  legacyDelivery,
  strongest,
  weakest,
  excluded,
  legacy,
  failures,
  campaignReturn,
  loading
}: {
  sent?: number;
  delivery?: number | null;
  read?: number | null;
  failed?: number;
  legacyDelivery?: number | null;
  strongest: CampaignSample[];
  weakest: CampaignSample[];
  excluded: number;
  legacy?: CampaignAnalytics;
  failures?: AnalyticsDepth["failure_reasons"];
  campaignReturn?: AnalyticsDepth["campaign_return"];
  loading: boolean;
}) {
  const { t } = useTranslation();
  const c = (key: string, opts?: Record<string, unknown>) => t(`analyticsUi.campaigns.${key}`, opts);
  return (
    <div className="rp-view">
      <KpiGrid columns={4}>
        <Kpi icon="send" tone="blue" label={c("summarySent")} value={sent} loading={loading} />
        <Kpi icon="checks" tone="green" label={c("summaryDelivery")} value={delivery ?? null} display={(value) => formatPercent(value)} loading={loading} />
        <Kpi icon="eye" tone="teal" label={c("summaryRead")} value={read ?? null} display={(value) => formatPercent(value)} loading={loading} />
        <Kpi icon="alert" tone="red" label={c("summaryFailed")} value={failed} loading={loading} />
      </KpiGrid>
      <Note>{c("basis")}</Note>
      {legacyDelivery != null && delivery != null && Math.abs(legacyDelivery - delivery) >= 5 && <Note tone="warn">{c("different", { rate: legacyDelivery })}</Note>}
      <Note>{c("sample", { min: 30 })}</Note>
      <div className="rp-grid rp-grid-2">
        <Card title={c("strongest")}>
          {strongest.length === 0 ? (
            <p className="rp-muted">{c("noSample")}</p>
          ) : (
            <CampaignRank rows={strongest} rate={(row) => formatPercent(row.readRate)} rateLabel={c("readRate")} />
          )}
        </Card>
        <Card title={c("weakest")}>
          {weakest.length === 0 ? (
            <p className="rp-muted">{c("noSample")}</p>
          ) : (
            <CampaignRank rows={weakest} rate={(row) => formatPercent(row.failRate)} rateLabel={c("failRate")} />
          )}
        </Card>
      </div>
      {excluded > 0 && <p className="rp-muted">{c("tooSmall", { count: excluded })}</p>}
      {(failures ?? []).length > 0 && (
        <Card title={c("failures")}>
          <StatList items={(failures ?? []).map((item) => ({ label: t(`analyticsUi.campaigns.reasons.${item.code}`, { defaultValue: item.code }), value: formatNumber(item.count) }))} />
        </Card>
      )}
      {campaignReturn && (
        <Card title={c("returnTitle")}>
          <p className="rp-muted">{c("returnBody", { won: formatNumber(campaignReturn.won_value), purchases: formatNumber(campaignReturn.purchase_value) })}</p>
          {campaignReturn.roi != null ? <p>{formatPercent(campaignReturn.roi)}</p> : <Note>{c("noCost")}</Note>}
        </Card>
      )}
      <Card title={c("next")}>
        <p className="rp-muted">{c("nextBody")}</p>
      </Card>
      <Card title={c("list")} flush>
        <div className="cmp-table-scroll">
          <table className="cmp-table">
            <thead>
              <tr>
                <th>{c("name")}</th>
                <th>{c("status")}</th>
                <th className="is-num">{c("recipients")}</th>
                <th className="is-num">{c("delivery")}</th>
                <th className="is-num">{c("read")}</th>
              </tr>
            </thead>
            <tbody>
              {(legacy?.campaigns ?? []).map((item) => (
                <tr key={item.id}>
                  <td data-label={c("name")}>
                    <Link to={`/campaigns?id=${item.id}`}>{item.name}</Link>
                  </td>
                  <td data-label={c("status")}>{item.status}</td>
                  <td className="is-num" data-label={c("recipients")}>{formatNumber(item.recipients)}</td>
                  <td className="is-num" data-label={c("delivery")}>
                    {formatDeliveryRate(item.delivery_rate ?? undefined, { total: item.recipients, sent: item.sent, delivered: item.delivered, read: item.read, failed: item.failed })}
                  </td>
                  <td className="is-num" data-label={c("read")}>
                    {formatReadRate(item.read_rate ?? undefined, { total: item.recipients, sent: item.sent, delivered: item.delivered, read: item.read, failed: item.failed })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function CampaignRank({ rows, rate, rateLabel }: { rows: CampaignSample[]; rate: (row: CampaignSample) => string; rateLabel: string }) {
  const { t } = useTranslation();
  return (
    <ul className="an-rank">
      {rows.map((row) => (
        <li key={row.id}>
          <Link to={`/campaigns?id=${row.id}`}>{row.name}</Link>
          <span>
            {t("analyticsUi.campaigns.sent")} {formatNumber(row.sent)} · {rateLabel} {rate(row)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ConversationsView({
  matrix,
  peak,
  windows,
  anomalies,
  selected,
  onSelect,
  depth
}: {
  matrix: number[][];
  peak: number;
  windows: PeakWindow;
  anomalies: Anomaly[];
  selected: { dow: number; hour: number; count: number } | null;
  onSelect: (cell: { dow: number; hour: number; count: number }) => void;
  depth?: AnalyticsDepth;
}) {
  const { t } = useTranslation();
  const c = (key: string, opts?: Record<string, unknown>) => t(`analyticsUi.conversations.${key}`, opts);
  const days = t("analyticsUi.daysShort", { returnObjects: true }) as string[];
  return (
    <div className="rp-view">
      <Card title={c("heat")} tip={c("heatHint")}>
        <div className="an-heat">
          <div className="an-heat-grid">
            <span />
            {Array.from({ length: 24 }, (_, hour) => (
              <span key={hour} className="an-heat-hour">{hour % 3 === 0 ? hour : ""}</span>
            ))}
            {matrix.map((row, dow) => (
              <div key={dow} className="an-heat-row">
                <span>{days[dow] ?? DAY_LABELS.current[dow]}</span>
                {row.map((count, hour) => {
                  const intensity = peak > 0 ? count / peak : 0;
                  const active = selected?.dow === dow && selected?.hour === hour;
                  return (
                    <button
                      key={hour}
                      type="button"
                      className={active ? "is-active" : ""}
                      style={{ background: `rgba(15, 159, 143, ${0.08 + intensity * 0.85})` }}
                      title={c("cell", { day: days[dow], hour, count: formatNumber(count) })}
                      onClick={() => onSelect({ dow, hour, count })}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        {selected && <p className="rp-muted">{c("cell", { day: days[selected.dow], hour: selected.hour, count: formatNumber(selected.count) })}</p>}
      </Card>
      <div className="rp-grid rp-grid-2">
        <Card title={c("peaks")}>
          <StatList items={windows.hours.map((hour) => ({ label: `${hour}:00`, value: formatNumber(matrix.reduce((sum, row) => sum + (row[hour] ?? 0), 0)) }))} />
        </Card>
        <Card title={c("peakDays")}>
          <StatList items={windows.days.map((dow) => ({ label: days[dow] ?? "", value: formatNumber(matrix[dow]?.reduce((sum, count) => sum + count, 0) ?? 0) }))} />
        </Card>
      </div>
      {anomalies.slice(0, 3).map((item) => (
        <Note key={item.date} tone="warn">
          {c("anomalyBody", { date: item.date, value: formatNumber(item.value), median: formatNumber(item.median) })}
        </Note>
      ))}
      <Note>{c("missing")}</Note>
      {depth && (
        <>
          <KpiGrid columns={4}>
            <Kpi icon="reply" tone="teal" label={c("reply")} value={depth.reply_rate} display={(value) => formatPercent(value)} />
            <Kpi icon="link" tone="blue" label={c("clicks")} value={depth.link_clicks} />
            <Kpi icon="refresh" tone="amber" label={c("reopens")} value={depth.reopens} />
            <Kpi icon="users" tone="purple" label={c("transfers")} value={depth.transfers} />
          </KpiGrid>
          {depth.reply_rate == null ? <p className="rp-muted">{c("replyEmpty")}</p> : <p className="rp-muted">{c("replyBody", { rate: formatPercent(depth.reply_rate), replied: formatNumber(depth.replied_conversations), outbound: formatNumber(depth.outbound_conversations) })}</p>}
          {!depth.link_clicks_scoped && <Note>{c("clicksUnscoped")}</Note>}
          <div className="rp-grid rp-grid-2">
            <Card title={c("topics")}>
              <StatList items={depth.topics.map((item) => ({ label: t(`analyticsUi.conversations.intents.${item.code}`, { defaultValue: item.code }), value: formatNumber(item.count) }))} />
            </Card>
            <Card title={c("repeated")}>
              {(depth.repeated_questions ?? []).length === 0 ? <p className="rp-muted">{t("reportsUi.state.emptyNow")}</p> : <StatList items={depth.repeated_questions.map((item) => ({ label: item.text, value: formatNumber(item.count) }))} />}
            </Card>
          </div>
          <StatList items={[{ label: c("complaints"), value: formatNumber(depth.complaints) }, { label: c("questions"), value: formatNumber(depth.questions) }]} />
          <Card title={c("wait")}>
            {depth.wait_by_hour.every((item) => item.samples === 0) ? (
              <p className="rp-muted">{c("waitEmpty")}</p>
            ) : (
              <StatList items={depth.wait_by_hour.filter((item) => item.samples > 0).map((item) => ({ label: `${String(item.hour).padStart(2, "0")}:00 UTC`, value: formatMinutes(item.average_minutes) }))} />
            )}
          </Card>
          <Card title={c("tone")}>
            {depth.tone.enabled ? (
              <>
                <Note>{c("toneOn")}</Note>
                <StatList items={(["positive", "frustrated", "urgent", "neutral"] as const).map((key) => ({ label: t(`analyticsUi.conversations.emotions.${key}`), value: formatNumber(depth.tone[key]) }))} />
              </>
            ) : (
              <Note>{c("toneOff")}</Note>
            )}
          </Card>
        </>
      )}
      <Link to="/inbox?filter=waiting&needs_reply=1" className="cmp-btn cmp-btn-ghost">
        <CIcon name="open" size={15} />
        {c("unanswered")}
      </Link>
    </div>
  );
}

export function TeamView({ agents, csat, teams, loading }: { agents: AgentRow[]; csat: { score: string; count: number }[]; teams?: AnalyticsDepth["teams"]; loading: boolean }) {
  const { t } = useTranslation();
  const m = (key: string) => t(`analyticsUi.team.${key}`);
  const quiet = !loading && agents.length > 0 && agents.every((agent) => agent.open_conversations + agent.closed_conversations === 0);
  return (
    <div className="rp-view">
      {quiet && <Note>{m("quiet")}</Note>}
      <Card title={m("csat")}>
        <HBars rows={csat.map((item) => ({ key: item.score, label: item.score, values: [item.count] }))} series={[{ label: m("csat"), color: "#0f9f8f" }]} emptyLabel={t("reportsUi.state.emptyNow")} />
      </Card>
      <Card title={m("title")} flush>
        <div className="cmp-table-scroll">
          <table className="cmp-table">
            <thead>
              <tr>
                <th>{m("agent")}</th>
                <th>{m("role")}</th>
                <th className="is-num">{m("open")}</th>
                <th className="is-num">{m("closed")}</th>
                <th className="is-num">{m("first")}</th>
                <th className="is-num">{m("sla")}</th>
                <th className="is-num">CSAT</th>
                <th className="is-num">{m("deals")}</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((agent) => (
                <tr key={agent.membership_id}>
                  <td data-label={m("agent")}>{agent.user_name}</td>
                  <td data-label={m("role")}>{agent.role}</td>
                  <td className="is-num" data-label={m("open")}>{formatNumber(agent.open_conversations)}</td>
                  <td className="is-num" data-label={m("closed")}>{formatNumber(agent.closed_conversations)}</td>
                  <td className="is-num" data-label={m("first")}>{formatMinutes(agent.first_response_avg_minutes)}</td>
                  <td className="is-num" data-label={m("sla")}>{formatPercent(agent.sla_compliance_pct)}</td>
                  <td className="is-num" data-label="CSAT">{agent.csat_average ?? "—"}</td>
                  <td className="is-num" data-label={m("deals")}>{formatNumber(agent.deals_won)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {(teams ?? []).length > 0 && (
        <Card title={m("teams")} flush>
          <div className="cmp-table-scroll">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>{m("teams")}</th>
                  <th className="is-num">{m("members")}</th>
                  <th className="is-num">{m("open")}</th>
                  <th className="is-num">{m("closed")}</th>
                  <th className="is-num">{m("deals")}</th>
                </tr>
              </thead>
              <tbody>
                {teams?.map((team) => (
                  <tr key={team.id ?? "unassigned"}>
                    <td>{team.name === "unassigned" ? m("unassigned") : team.name}</td>
                    <td className="is-num">{formatNumber(team.members)}</td>
                    <td className="is-num">{formatNumber(team.open_conversations)}</td>
                    <td className="is-num">{formatNumber(team.closed_conversations)}</td>
                    <td className="is-num">{formatNumber(team.deals_won)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="rp-muted">{t("analytics.csatHint")}</p>
    </div>
  );
}

export function SalesView({
  revenue,
  follow,
  loading
}: {
  revenue?: { pipeline_value: number; won_value: number; open_deals: number; won_count: number; forecast: number; velocity_days: number | null; funnel: { stage: string; count: number }[] };
  follow?: { overdue: number; unassigned: number; loss_reasons: Record<string, number>; lost_total: number };
  loading: boolean;
}) {
  const { t } = useTranslation();
  const s = (key: string) => t(`analyticsUi.sales.${key}`);
  const empty = !loading && revenue && revenue.open_deals === 0 && revenue.won_count === 0;
  const steps = funnelSteps(revenue?.funnel ?? []);
  return (
    <div className="rp-view">
      {empty && <Note tone="warn">{s("empty")}</Note>}
      <KpiGrid columns={4}>
        <Kpi icon="cart" tone="blue" label={s("pipeline")} value={revenue?.pipeline_value} loading={loading} />
        <Kpi icon="check" tone="green" label={s("won")} value={revenue?.won_value} loading={loading} />
        <Kpi icon="layers" tone="amber" label={s("openDeals")} value={revenue?.open_deals} loading={loading} />
        <Kpi icon="flag" tone="purple" label={s("weighted")} tip={s("weightedHint")} value={empty ? null : revenue?.forecast} loading={loading} />
      </KpiGrid>
      <div className="rp-grid rp-grid-2">
        <Card title={s("stages")}>
          <ol className="an-funnel">
            {steps.map((step) => (
              <li key={step.stage}>
                <span>{STAGE_LABELS[step.stage] ?? step.stage}</span>
                <strong>{formatNumber(step.count)}</strong>
                {step.rateFromPrevious != null && <small>{formatPercent(step.rateFromPrevious)}</small>}
              </li>
            ))}
          </ol>
          <StatList items={[{ label: s("velocity"), value: revenue?.velocity_days == null ? "—" : formatNumber(revenue.velocity_days) }]} />
        </Card>
        <Card title={s("follow")}>
          <StatList
            items={[
              { label: s("overdue"), value: formatNumber(follow?.overdue) },
              { label: s("unassigned"), value: formatNumber(follow?.unassigned) }
            ]}
          />
          {(follow?.lost_total ?? 0) > 0 && (
            <>
              <h3 className="an-section">{s("losses")}</h3>
              <HBars
                rows={Object.entries(follow?.loss_reasons ?? {})
                  .filter(([, count]) => count > 0)
                  .map(([key, count]) => ({ key, label: t(`analyticsUi.sales.loss.${key}`, { defaultValue: key }), values: [count] }))}
                series={[{ label: s("losses"), color: "#e0a100" }]}
                emptyLabel={t("reportsUi.state.emptyNow")}
              />
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

function funnelSteps(steps: { stage: string; count: number }[]): FunnelStep[] {
  return steps.map((step, index) => ({
    ...step,
    rateFromPrevious: index === 0 || steps[index - 1].count === 0 ? null : Math.round((step.count / steps[index - 1].count) * 1000) / 10
  }));
}

export function ChannelsView({ accounts, delivery, loading }: { accounts: WhatsappAccount[]; delivery?: AnalyticsDepth["delivery_by_number"]; loading: boolean }) {
  const { t } = useTranslation();
  const c = (key: string) => t(`analyticsUi.channels.${key}`);
  return (
    <div className="rp-view">
      <Note>{c("hint")}</Note>
      <Card title={c("number")} flush>
        {loading ? (
          <span className="cmp-skel cmp-skel-line" />
        ) : (
          <div className="cmp-table-scroll">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>{c("number")}</th>
                  <th>{c("name")}</th>
                  <th>{c("status")}</th>
                  <th>{c("quality")}</th>
                  <th>{c("limit")}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id}>
                    <td data-label={c("number")} dir="ltr">{account.display_phone_number || "—"}</td>
                    <td data-label={c("name")}>{account.verified_name || "—"}</td>
                    <td data-label={c("status")}>{account.status}</td>
                    <td data-label={c("quality")}>{account.quality_rating || "—"}</td>
                    <td data-label={c("limit")}>{account.messaging_limit_tier || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title={c("delivery")} flush>
        <div className="cmp-table-scroll">
          <table className="cmp-table">
            <thead>
              <tr>
                <th>{c("number")}</th>
                <th className="is-num">{c("sent")}</th>
                <th className="is-num">{c("delivered")}</th>
                <th className="is-num">{c("failed")}</th>
                <th className="is-num">{c("delivery")}</th>
              </tr>
            </thead>
            <tbody>
              {(delivery ?? []).map((row) => (
                <tr key={row.phone}>
                  <td dir="ltr">{row.phone}</td>
                  <td className="is-num">{formatNumber(row.sent)}</td>
                  <td className="is-num">{formatNumber(row.delivered)}</td>
                  <td className="is-num">{formatNumber(row.failed)}</td>
                  <td className="is-num">{formatPercent(row.delivery_rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export function GrowthView({ data, error, onRetry }: { data?: CtwaDashboard; error?: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const g = (key: string, opts?: Record<string, unknown>) => t(`analyticsUi.growth.${key}`, opts);
  if (error && !data) {
    return (
      <div className="rp-view">
        <Note tone="warn">{g("unavailable")}</Note>
        <ErrorState error={error} onRetry={onRetry} />
      </div>
    );
  }
  return (
    <div className="rp-view">
      <KpiGrid columns={3}>
        <Kpi icon="users" tone="teal" label={g("leads")} value={data?.ctwa_leads} />
        <Kpi icon="link" tone="blue" label={g("clicks")} value={data?.tracked_link_clicks} />
        <Kpi icon="cart" tone="green" label={g("deals")} value={data?.deals_from_ctwa} />
      </KpiGrid>
      <div className="rp-grid rp-grid-2">
        <Card title={g("sources")}>
          {(data?.sources ?? []).length === 0 ? (
            <p className="rp-muted">{t("reportsUi.state.emptyNow")}</p>
          ) : (
            <StatList items={(data?.sources ?? []).map((row) => ({ label: row.source, value: formatNumber(row.count) }))} />
          )}
        </Card>
        <Card title={g("links")}>
          <ul className="an-rank">
            {(data?.tracked_links ?? []).map((link) => (
              <li key={link.slug}>
                <strong>{link.name}</strong>
                <span>{g("clicksCount", { count: link.clicks })}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

export function AiAnalyticsView({
  metrics,
  automations,
  usage
}: {
  metrics?: { total: number; auto_reply_count: number; suggest_count: number; fail_count: number };
  automations?: { total_runs: number; success_rate: number | null };
  usage?: AnalyticsDepth["ai"];
}) {
  const { t } = useTranslation();
  const a = (key: string) => t(`analyticsUi.ai.${key}`);
  return (
    <div className="rp-view">
      <Note>{a("note")}</Note>
      <KpiGrid columns={4}>
        <Kpi icon="layers" tone="teal" label={a("decisions")} value={metrics?.total} />
        <Kpi icon="reply" tone="green" label={a("auto")} value={metrics?.auto_reply_count} />
        <Kpi icon="user" tone="blue" label={a("suggest")} value={metrics?.suggest_count} />
        <Kpi icon="alert" tone="red" label={a("fail")} value={metrics?.fail_count} />
      </KpiGrid>
      {usage && (
        <Card title={a("tokens")}>
          <StatList
            items={[
              { label: a("decisions"), value: formatNumber(usage.decisions) },
              { label: a("tokens"), value: usage.prompt_tokens == null ? "—" : `${formatNumber(usage.prompt_tokens)} / ${formatNumber(usage.completion_tokens)}` },
              { label: a("cost"), value: usage.cost == null ? "—" : formatNumber(usage.cost) }
            ]}
          />
          {!usage.cost_recorded && <p className="rp-muted">{a("noCost")}</p>}
        </Card>
      )}
      <Card title={a("automations")}>
        <StatList
          items={[
            { label: a("runs"), value: formatNumber(automations?.total_runs) },
            { label: a("rate"), value: formatPercent(automations?.success_rate) }
          ]}
        />
      </Card>
    </div>
  );
}

export function ForecastView({ forecast, points }: { forecast: VolumeForecast; points: { date: string; outbound: number }[] }) {
  const { t } = useTranslation();
  const f = (key: string, opts?: Record<string, unknown>) => t(`analyticsUi.forecast.${key}`, opts);
  return (
    <div className="rp-view">
      <Card title={f("title")}>
        {!forecast.enough && <p className="rp-muted">{f("need")}</p>}
        {forecast.enough && !forecast.reliable && <Note tone="warn">{f("withheld")}</Note>}
        {forecast.reliable && forecast.average != null && <p>{f("reliable", { average: formatNumber(forecast.average), r2: forecast.r2 })}</p>}
      </Card>
      <Card title={f("chart")}>
        <ActivityChart points={points} series={[{ key: "outbound", label: t("analyticsUi.metrics.messages_outbound"), color: "#0f9f8f" }]} emptyLabel={t("reportsUi.state.empty")} />
      </Card>
    </div>
  );
}

export function AdvisorView({ findings, insights, onOpen }: { findings: Finding[]; insights: AnalyticsInsight[]; onOpen: (finding: Finding) => void }) {
  const { t } = useTranslation();
  return (
    <div className="rp-view">
      <div className="an-findings">
        {findings.map((item) => (
          <FindingButton key={item.id} finding={item} onOpen={onOpen} />
        ))}
      </div>
      <Card title={t("analyticsUi.advisor.server")} tip={t("analyticsUi.advisor.serverHint")}>
        <ul className="an-server">
          {insights.map((item) => (
            <li key={item.code} className={`is-${item.level}`}>
              <strong>{item.title_key ? t(item.title_key, item.params) : item.title}</strong>
              <p>{item.message_key ? t(item.message_key, item.params) : item.message}</p>
              {item.action_path && (
                <Link to={item.action_path} className="cmp-link-button">
                  {t("analyticsUi.open")}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Card title={t("analyticsUi.advisor.unavailable")}>
        <p className="rp-muted">{t("analyticsUi.advisor.gaps")}</p>
      </Card>
    </div>
  );
}

