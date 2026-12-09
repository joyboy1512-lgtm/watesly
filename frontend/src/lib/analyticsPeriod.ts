/** Period control for analytics. Rolling windows stay 7, 30, or 90 days.
 * A custom range is the same idea as the reports preset: both dates apply, and
 * choosing 30 days drops them.
 */

const ROLLING = [7, 30, 90] as const;

export function rollingAnalyticsDays(value: number): 7 | 30 | 90 {
  return (ROLLING as readonly number[]).includes(value) ? (value as 7 | 30 | 90) : 30;
}

export function customSpanDays(from: string, to: string): number | null {
  if (!from || !to || to < from) return null;
  const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  if (!Number.isFinite(span) || span <= 0) return null;
  return Math.min(365, span);
}

export function analyticsPeriodValue(days: number, from: string, to: string, period: string | null): "7" | "30" | "90" | "custom" {
  if (period === "custom" || (from && to)) return "custom";
  const rolling = rollingAnalyticsDays(days);
  return String(rolling) as "7" | "30" | "90";
}

export function applyAnalyticsPeriod(params: URLSearchParams, value: string, fallback: { from: string; to: string }): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value === "custom") {
    next.set("period", "custom");
    if (!next.get("from") || !next.get("to")) {
      next.set("from", fallback.from);
      next.set("to", fallback.to);
    }
    return next;
  }
  next.delete("period");
  next.delete("from");
  next.delete("to");
  const days = rollingAnalyticsDays(Number(value));
  if (days === 30) next.delete("days");
  else next.set("days", String(days));
  return next;
}
