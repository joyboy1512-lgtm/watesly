import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { campaignAnalyticsApi, campaignKeys, todayInZone, type CalendarEvent } from "./campaignAnalytics";
import { CIcon } from "./CampaignIcons";
import { STATUS_META, formatNumber, formatTime, statusLabel } from "./campaignUi";

type Mode = "month" | "week" | "day";
type Params = Record<string, string | number | string[] | undefined>;

function iso(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Week starts on Saturday in Arabic (Gulf convention) and Monday in English. */
function startOfWeek(date: Date, weekStart: number) {
  const diff = (date.getDay() - weekStart + 7) % 7;
  return addDays(date, -diff);
}

function localDayKey(value: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  } catch {
    return value.slice(0, 10);
  }
}

function rangeFor(mode: Mode, anchor: Date, weekStart: number) {
  if (mode === "day") return { start: anchor, end: anchor };
  if (mode === "week") {
    const start = startOfWeek(anchor, weekStart);
    return { start, end: addDays(start, 6) };
  }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first, weekStart);
  return { start, end: addDays(start, 41) };
}

function EventChip({ event, timeZone, onOpen, expanded }: { event: CalendarEvent; timeZone?: string; onOpen: (id: string) => void; expanded?: boolean }) {
  const { t } = useTranslation();
  const tone = STATUS_META[event.status]?.tone ?? "gray";
  return (
    <button
      type="button"
      className={`cmp-cal-event tone-${tone}${expanded ? " is-expanded" : ""}`}
      onClick={() => onOpen(event.id)}
      title={`${event.name} · ${statusLabel(event.status)} · ${formatTime(event.at, timeZone)}`}
    >
      <span className="cmp-cal-time" dir="ltr">{formatTime(event.at, timeZone)}</span>
      <span className="cmp-cal-name">{event.name}</span>
      {expanded && (
        <span className="cmp-cal-meta">
          {statusLabel(event.status)} · {event.basis === "scheduled_at" ? t("campaignsUi.calendar.scheduled") : t("campaignsUi.calendar.started")} ·{" "}
          {formatNumber(event.metrics.recipients)} {t("campaignsUi.metrics.recipients")}
          {event.template.name ? ` · ${event.template.name}` : ""}
        </span>
      )}
    </button>
  );
}

export default function CampaignCalendar({
  params,
  timeZone,
  mode,
  onModeChange,
  onOpen,
  refetchInterval
}: {
  params: Params;
  timeZone?: string;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  onOpen: (id: string) => void;
  refetchInterval: number | false;
}) {
  const { t, i18n } = useTranslation();
  const c = (key: string, opts?: Record<string, unknown>) => t(`campaignsUi.calendar.${key}`, opts);
  const isEn = i18n.language === "en";
  const loc = isEn ? "en-GB" : "ar-u-nu-latn";
  const weekStart = isEn ? 1 : 6;
  const [anchor, setAnchor] = useState(() => todayInZone(timeZone));
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const todayKey = iso(todayInZone(timeZone));

  const { start, end } = rangeFor(mode, anchor, weekStart);
  const { date_from: _from, date_to: _to, ...rest } = params;
  const queryParams = { ...rest, start: iso(start), end: iso(end) };
  const query = useQuery({
    queryKey: campaignKeys.calendar(queryParams),
    queryFn: ({ signal }) => campaignAnalyticsApi.calendar(queryParams, signal),
    placeholderData: (previous) => previous,
    refetchInterval
  });

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of query.data?.events ?? []) {
      const key = localDayKey(event.at, timeZone);
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.at.localeCompare(b.at));
    return map;
  }, [query.data, timeZone]);

  const shift = (direction: number) => {
    if (mode === "day") setAnchor((d) => addDays(d, direction));
    else if (mode === "week") setAnchor((d) => addDays(d, 7 * direction));
    else setAnchor((d) => new Date(d.getFullYear(), d.getMonth() + direction, 1));
    setExpandedDay(null);
  };

  const title =
    mode === "month"
      ? new Intl.DateTimeFormat(loc, { month: "long", year: "numeric" }).format(anchor)
      : mode === "week"
        ? `${new Intl.DateTimeFormat(loc, { day: "numeric", month: "short" }).format(start)} – ${new Intl.DateTimeFormat(loc, { day: "numeric", month: "short", year: "numeric" }).format(end)}`
        : new Intl.DateTimeFormat(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(anchor);

  const weekdayNames = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(loc, { weekday: "short" }).format(addDays(startOfWeek(new Date(2026, 0, 7), weekStart), index))
  );

  const days = Array.from({ length: mode === "month" ? 42 : mode === "week" ? 7 : 1 }, (_, index) => addDays(start, index));
  const limit = mode === "month" ? 3 : 50;
  const total = query.data?.events.length ?? 0;

  return (
    <div className="cmp-calendar-card">
      <div className="cmp-cal-head">
        <div className="cmp-cal-nav">
          <button type="button" className="cmp-btn cmp-btn-ghost cmp-btn-sm" onClick={() => { setAnchor(todayInZone(timeZone)); setExpandedDay(null); }}>
            {c("today")}
          </button>
          <button type="button" className="cmp-icon-btn" aria-label={c("previous")} onClick={() => shift(-1)}>
            <CIcon name="chevronLeft" size={18} className="cmp-flip-rtl" />
          </button>
          <button type="button" className="cmp-icon-btn" aria-label={c("next")} onClick={() => shift(1)}>
            <CIcon name="chevronRight" size={18} className="cmp-flip-rtl" />
          </button>
          <h3>{title}</h3>
          {query.isFetching && <span className="cmp-spinner" aria-hidden="true" />}
        </div>
        <div className="cmp-segmented" role="tablist">
          {(["month", "week", "day"] as Mode[]).map((item) => (
            <button key={item} type="button" role="tab" aria-selected={mode === item} className={mode === item ? "is-active" : ""} onClick={() => onModeChange(item)}>
              {c(item)}
            </button>
          ))}
        </div>
      </div>

      <p className="cmp-hint cmp-cal-note">
        <CIcon name="info" size={14} /> {c("note")}
      </p>
      {query.data?.truncated && <p className="cmp-warn">{c("truncated")}</p>}
      {query.isError && (
        <div className="cmp-inline-error">
          {t("campaignsUi.table.error")}
          <button type="button" className="cmp-link-button" onClick={() => query.refetch()}>{t("campaignsUi.table.retry")}</button>
        </div>
      )}

      {mode !== "day" && (
        <div className="cmp-cal-weekdays">
          {weekdayNames.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
      )}
      <div className={`cmp-cal-grid mode-${mode}`}>
        {days.map((day) => {
          const key = iso(day);
          const events = byDay.get(key) ?? [];
          const outside = mode === "month" && day.getMonth() !== anchor.getMonth();
          const expanded = expandedDay === key;
          const shown = expanded ? events : events.slice(0, limit);
          return (
            <div key={key} className={`cmp-cal-day${outside ? " is-outside" : ""}${key === todayKey ? " is-today" : ""}`}>
              <span className="cmp-cal-date">
                {mode === "day" ? "" : new Intl.DateTimeFormat(loc, { day: "numeric" }).format(day)}
              </span>
              <div className="cmp-cal-events">
                {shown.map((event) => (
                  <EventChip key={event.id} event={event} timeZone={timeZone} onOpen={onOpen} expanded={mode !== "month"} />
                ))}
                {events.length > shown.length && (
                  <button type="button" className="cmp-cal-more" onClick={() => setExpandedDay(key)}>
                    {c("more", { count: events.length - shown.length })}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!query.isLoading && total === 0 && !query.isError && <p className="cmp-empty-inline">{c("empty")}</p>}
    </div>
  );
}
