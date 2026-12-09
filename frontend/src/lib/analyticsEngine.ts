/**
 * Deterministic analysis over numbers the existing APIs already return.
 * Nothing here invents a metric, and a relationship is never treated as a cause.
 */

export const MIN_CAMPAIGN_SENDS = 30;
export const MIN_SERIES_DAYS = 14;
export const FORECAST_MIN_R2 = 0.25;

export type Direction = "up" | "down" | "flat" | "new";

export type ChangeRow = {
  key: string;
  current: number;
  previous: number;
  /** Null when the previous period is 0 and this one is not: there is no baseline, so no percent. */
  change: number | null;
  direction: Direction;
};

/** Percent change that refuses the misleading "100%" produced when the previous value is 0. */
export function honestPercent(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function periodChanges(current: Record<string, number>, previous: Record<string, number>, keys: string[]): ChangeRow[] {
  return keys.map((key) => {
    const now = current[key] ?? 0;
    const before = previous[key] ?? 0;
    const change = honestPercent(now, before);
    const direction: Direction = change == null ? "new" : change > 0 ? "up" : change < 0 ? "down" : "flat";
    return { key, current: now, previous: before, change, direction };
  });
}

/** Whole-hour offset of a time zone at a given instant (Kuwait is +3 all year). */
export function zoneOffsetHours(timeZone: string, at = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).formatToParts(at);
    const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const asUtc = Date.UTC(pick("year"), pick("month") - 1, pick("day"), pick("hour") === 24 ? 0 : pick("hour"), pick("minute"));
    return Math.round((asUtc - at.getTime()) / 3_600_000);
  } catch {
    return 3;
  }
}

/** Move a Sunday-first UTC heatmap into the workspace time zone. */
export function shiftHeatmap(matrix: number[][], offsetHours: number): number[][] {
  const shifted = Array.from({ length: 7 }, () => Array(24).fill(0));
  const offset = ((Math.trunc(offsetHours) % 24) + 24) % 24;
  matrix.forEach((row, day) => {
    row.forEach((count, hour) => {
      const hourOfWeek = day * 24 + hour + offset;
      const nextDay = Math.floor(hourOfWeek / 24) % 7;
      shifted[nextDay][hourOfWeek % 24] += count;
    });
  });
  return shifted;
}

export function heatmapPeak(matrix: number[][]): number {
  return matrix.reduce((max, row) => Math.max(max, ...row), 0);
}

export type PeakWindow = { hours: number[]; days: number[]; top: { dow: number; hour: number; count: number }[] };

export function peakWindows(matrix: number[][]): PeakWindow {
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, total: matrix.reduce((sum, row) => sum + (row[hour] ?? 0), 0) }));
  const byDay = matrix.map((row, dow) => ({ dow, total: row.reduce((sum, count) => sum + count, 0) }));
  const cells = matrix.flatMap((row, dow) => row.map((count, hour) => ({ dow, hour, count })));
  return {
    hours: [...byHour].sort((a, b) => b.total - a.total).slice(0, 3).map((item) => item.hour),
    days: [...byDay].sort((a, b) => b.total - a.total).slice(0, 2).map((item) => item.dow),
    top: cells.sort((a, b) => b.count - a.count).slice(0, 3)
  };
}

export type DailyPoint = { date: string; inbound: number; outbound: number };

/** Drop the newest day: it is still in progress and would bend every comparison. */
export function completedDays(series: DailyPoint[]): DailyPoint[] {
  return series.length > 1 ? series.slice(0, -1) : series;
}

export type Anomaly = { date: string; value: number; median: number; kind: "high" | "low" };

export function dailyAnomalies(series: DailyPoint[], key: "inbound" | "outbound" = "outbound"): Anomaly[] {
  const days = completedDays(series);
  if (days.length < MIN_SERIES_DAYS) return [];
  const values = [...days.map((day) => day[key])].sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)] ?? 0;
  if (median <= 0) return [];
  const found: Anomaly[] = [];
  for (const day of days) {
    const value = day[key];
    if (value >= median * 2.5 && value >= median + 20) found.push({ date: day.date, value, median, kind: "high" });
    else if (value <= median * 0.25 && median >= 40) found.push({ date: day.date, value, median, kind: "low" });
  }
  return found;
}

export type VolumeForecast = {
  enough: boolean;
  reliable: boolean;
  r2: number | null;
  average: number | null;
  direction: "up" | "down" | "flat" | null;
};

/** Straight-line estimate of daily volume. Withheld unless the line actually fits. */
export function forecastVolume(values: number[]): VolumeForecast {
  const empty = { enough: false, reliable: false, r2: null, average: null, direction: null };
  if (values.length < MIN_SERIES_DAYS || values.every((value) => value === 0)) return empty;
  const count = values.length;
  const meanX = (count - 1) / 2;
  const meanY = values.reduce((sum, value) => sum + value, 0) / count;
  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < count; index += 1) {
    numerator += (index - meanX) * (values[index] - meanY);
    denominator += (index - meanX) ** 2;
  }
  const slope = denominator === 0 ? 0 : numerator / denominator;
  const intercept = meanY - slope * meanX;
  let total = 0;
  let residual = 0;
  for (let index = 0; index < count; index += 1) {
    const predicted = intercept + slope * index;
    total += (values[index] - meanY) ** 2;
    residual += (values[index] - predicted) ** 2;
  }
  const r2 = total === 0 ? 1 : Math.round((1 - residual / total) * 100) / 100;
  const next = Array.from({ length: 7 }, (_, step) => Math.max(0, intercept + slope * (count + step)));
  const average = Math.round(next.reduce((sum, value) => sum + value, 0) / next.length);
  const direction = Math.abs(slope) < Math.max(1, meanY * 0.01) ? "flat" : slope > 0 ? "up" : "down";
  return { enough: true, reliable: r2 >= FORECAST_MIN_R2, r2, average, direction };
}

export type CampaignSample = {
  id: string;
  name: string;
  sent: number;
  readRate: number | null;
  failRate: number | null;
  failed: number;
};

/** Rank only campaigns with enough sends. A 100% read rate on a handful of messages is not a result. */
export function rankCampaigns(rows: CampaignSample[], minSent = MIN_CAMPAIGN_SENDS) {
  const eligible = rows.filter((row) => row.sent >= minSent && row.readRate != null);
  const strongest = [...eligible].sort((a, b) => (b.readRate ?? 0) - (a.readRate ?? 0) || b.sent - a.sent).slice(0, 3);
  const weakest = rows
    .filter((row) => row.sent >= minSent && (row.failRate ?? 0) > 0)
    .sort((a, b) => (b.failRate ?? 0) - (a.failRate ?? 0) || b.failed - a.failed)
    .slice(0, 3);
  return { strongest, weakest, excluded: rows.filter((row) => row.sent < minSent).length };
}

export type FunnelStep = { stage: string; count: number; rateFromPrevious: number | null };

export function funnelConversions(steps: { stage: string; count: number }[]): FunnelStep[] {
  return steps.map((step, index) => {
    const previous = index === 0 ? null : steps[index - 1].count;
    const rate = previous == null ? null : previous === 0 ? null : Math.round((step.count / previous) * 1000) / 10;
    return { stage: step.stage, count: step.count, rateFromPrevious: rate };
  });
}

export type FindingSeverity = "critical" | "warning" | "success" | "info";

export type Finding = {
  id: string;
  severity: FindingSeverity;
  titleKey: string;
  params: Record<string, string | number>;
  href?: string;
  /** A possible factor. Never presented as a proven cause. */
  factor?: boolean;
  action?: boolean;
};

export type AdvisorInput = {
  overview?: {
    current: Record<string, number>;
    previous: Record<string, number>;
    waitingNow: number;
    slaBreaches: number;
  } | null;
  campaign?: { sent: number; failed: number; deliveryRate: number | null } | null;
  strongest?: CampaignSample | null;
  weakest?: CampaignSample | null;
  funnelConversation?: number | null;
  funnelContacts?: number | null;
  inactive?: number | null;
  revenue?: { openDeals: number; won: number } | null;
  overdueFollowUps?: number | null;
  agentsQuiet?: boolean;
  aiDecisions?: number | null;
  outboundShare?: number | null;
  peakHours?: number[];
  anomaly?: Anomaly | null;
  forecast?: VolumeForecast | null;
};

const SEVERITY_ORDER: Record<FindingSeverity, number> = { critical: 0, warning: 1, success: 2, info: 3 };

/** The advisor is a ranked list of rules over recorded numbers, capped so the page stays readable. */
export function buildAdvisor(input: AdvisorInput): Finding[] {
  const findings: Finding[] = [];
  const add = (finding: Finding) => findings.push(finding);
  const current = input.overview?.current;
  const previous = input.overview?.previous;

  if ((input.overview?.waitingNow ?? 0) > 0) {
    add({ id: "waiting", severity: "critical", titleKey: "waitingNow", params: { count: input.overview?.waitingNow ?? 0 }, href: "/inbox?filter=waiting&needs_reply=1", action: true });
  }
  if ((input.overview?.slaBreaches ?? 0) > 0) {
    add({
      id: "sla",
      severity: "critical",
      titleKey: "slaBreach",
      params: { count: input.overview?.slaBreaches ?? 0 },
      href: "/inbox?filter=waiting&needs_reply=1&sla_breached=1",
      action: true
    });
  }
  if (current && current.messages_inbound === 0 && current.messages_outbound >= 100) {
    add({ id: "inbound", severity: "warning", titleKey: "inboundSilent", params: { outbound: current.messages_outbound }, href: "/whatsapp-connect", factor: true, action: true });
  }
  if (input.campaign && input.campaign.sent >= 100 && input.campaign.deliveryRate != null && input.campaign.deliveryRate < 90) {
    add({ id: "delivery", severity: "warning", titleKey: "deliveryLow", params: { rate: input.campaign.deliveryRate }, href: "/campaigns", factor: true, action: true });
  }
  if (input.campaign && input.campaign.sent >= 100 && input.campaign.failed / input.campaign.sent >= 0.08) {
    add({
      id: "failures",
      severity: "warning",
      titleKey: "failureHigh",
      params: { rate: Math.round((input.campaign.failed / input.campaign.sent) * 1000) / 10, failed: input.campaign.failed },
      href: "/campaigns",
      action: true
    });
  }
  if (current && previous) {
    const outbound = honestPercent(current.messages_outbound ?? 0, previous.messages_outbound ?? 0);
    if (outbound != null && outbound <= -15) add({ id: "outbound-down", severity: "warning", titleKey: "outboundDown", params: { change: Math.abs(outbound) }, href: "/campaigns", factor: true, action: true });
    if (outbound != null && outbound >= 15) add({ id: "outbound-up", severity: "success", titleKey: "outboundUp", params: { change: outbound }, factor: true });
    if ((previous.new_contacts ?? 0) === 0 && (current.new_contacts ?? 0) > 0) {
      add({ id: "contacts-new", severity: "info", titleKey: "contactsAllNew", params: { count: current.new_contacts }, href: "/contacts", factor: true });
    }
  }
  if ((input.overdueFollowUps ?? 0) > 0) {
    add({ id: "overdue", severity: "warning", titleKey: "overdue", params: { count: input.overdueFollowUps ?? 0 }, href: "/crm", action: true });
  }
  if (input.weakest && (input.weakest.failRate ?? 0) >= 15) {
    add({ id: "weak-campaign", severity: "warning", titleKey: "weakCampaign", params: { name: input.weakest.name, rate: input.weakest.failRate ?? 0 }, href: "/campaigns", action: true });
  }
  if (input.anomaly) {
    add({ id: "anomaly", severity: "warning", titleKey: "anomaly", params: { date: input.anomaly.date, value: input.anomaly.value, median: input.anomaly.median }, factor: true });
  }
  if (input.strongest?.readRate != null) {
    add({ id: "strong-campaign", severity: "success", titleKey: "strongCampaign", params: { name: input.strongest.name, rate: input.strongest.readRate, sent: input.strongest.sent } });
  }
  if (input.forecast?.reliable && input.forecast.average != null && input.forecast.direction) {
    const titleKey = input.forecast.direction === "up" ? "forecastUp" : input.forecast.direction === "down" ? "forecastDown" : "forecastFlat";
    add({ id: "forecast", severity: "info", titleKey, params: { average: input.forecast.average, r2: input.forecast.r2 ?? 0 } });
  }
  if ((input.funnelContacts ?? 0) > 0 && input.funnelConversation === 0) {
    add({ id: "no-chats", severity: "info", titleKey: "noConversations", params: { count: input.funnelContacts ?? 0 }, factor: true });
  }
  if ((input.inactive ?? 0) >= 50) {
    add({ id: "inactive", severity: "info", titleKey: "inactivePool", params: { count: input.inactive ?? 0 }, href: "/contacts", action: true });
  }
  if ((input.outboundShare ?? 0) >= 80 && (input.peakHours?.length ?? 0) > 0) {
    add({ id: "peaks", severity: "info", titleKey: "sendPeaks", params: { hours: (input.peakHours ?? []).join(", "), share: input.outboundShare ?? 0 }, factor: true });
  }
  if (input.revenue && input.revenue.openDeals === 0 && input.revenue.won === 0) {
    add({ id: "no-deals", severity: "info", titleKey: "noDeals", params: {}, href: "/crm" });
  }
  if (input.agentsQuiet) add({ id: "agents-quiet", severity: "info", titleKey: "noAgentWork", params: {} });
  if (input.aiDecisions === 0) add({ id: "ai-idle", severity: "info", titleKey: "aiIdle", params: {} });

  const ranked = [...findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const critical = ranked.filter((item) => item.severity === "critical");
  const rest = ranked.filter((item) => item.severity !== "critical");
  return [...critical, ...rest].slice(0, 8);
}

export type DataQuality = "measured" | "partial" | "missing";

export type DocumentedInsight = {
  id: string;
  change: number | null;
  affected: number;
  quality: DataQuality;
  sample: number | null;
  /** A possible reading of the number. Never a proven cause. */
  factor: boolean;
  metric: string;
  params: Record<string, string | number>;
  campaignId?: string;
};

export type InsightSource = {
  changes: ChangeRow[];
  slaBreaches: number | null;
  waiting: number | null;
  delivery: { sent: number; failed: number; rate: number | null } | null;
  weakestRead: { id: string; name: string; sent: number; readRate: number | null } | null;
  sampleDays: number;
};

/** Rank recorded changes ahead of partial snapshots. Missing inputs are left out. */
export function buildDocumentedInsights(source: InsightSource): DocumentedInsight[] {
  const rows: DocumentedInsight[] = [];
  for (const row of source.changes) {
    if (row.change == null || row.change === 0) continue;
    rows.push({
      id: row.key,
      change: row.change,
      affected: row.current,
      quality: "measured",
      sample: source.sampleDays,
      factor: false,
      metric: row.key,
      params: { change: Math.abs(row.change), affected: row.current, direction: row.direction }
    });
  }
  if (source.delivery && source.delivery.sent >= MIN_CAMPAIGN_SENDS && source.delivery.rate != null && source.delivery.rate < 90) {
    rows.push({
      id: "delivery",
      change: null,
      affected: source.delivery.failed,
      quality: "measured",
      sample: source.delivery.sent,
      factor: true,
      metric: "delivery",
      params: { rate: source.delivery.rate, failed: source.delivery.failed, sent: source.delivery.sent }
    });
  }
  if (source.weakestRead && source.weakestRead.sent >= MIN_CAMPAIGN_SENDS && source.weakestRead.readRate != null) {
    rows.push({
      id: "weakRead",
      change: null,
      affected: source.weakestRead.sent,
      quality: "measured",
      sample: source.weakestRead.sent,
      factor: true,
      metric: "read",
      campaignId: source.weakestRead.id,
      params: { name: source.weakestRead.name, rate: source.weakestRead.readRate, sent: source.weakestRead.sent }
    });
  }
  if ((source.slaBreaches ?? 0) > 0) {
    rows.push({
      id: "sla",
      change: null,
      affected: source.slaBreaches ?? 0,
      quality: "partial",
      sample: null,
      factor: false,
      metric: "sla",
      params: { count: source.slaBreaches ?? 0 }
    });
  }
  if ((source.waiting ?? 0) > 0) {
    rows.push({
      id: "waiting",
      change: null,
      affected: source.waiting ?? 0,
      quality: "partial",
      sample: null,
      factor: false,
      metric: "waiting",
      params: { count: source.waiting ?? 0 }
    });
  }
  return rankDocumentedInsights(rows);
}

export function rankDocumentedInsights(rows: DocumentedInsight[]): DocumentedInsight[] {
  const weight = (row: DocumentedInsight) => {
    const quality = row.quality === "measured" ? 2 : row.quality === "partial" ? 1 : 0;
    const magnitude = row.change == null ? (row.quality === "measured" ? 25 : 0) : Math.abs(row.change);
    return quality * 1_000_000 + magnitude * 1_000 + row.affected;
  };
  return [...rows].filter((row) => row.quality !== "missing").sort((a, b) => weight(b) - weight(a)).slice(0, 3);
}
