import { monthSpan, periodLabel, shiftMonth, todayInIndia } from "./format";

export type ReportView = "month" | "week";

/**
 * Which stretch of days the report covers.
 *
 * `offset` counts backwards from the one you are in: 0 is this month or this
 * week, -1 the one before. A month that has not finished stops at today, so
 * the budget pace does not draw a flat line into the future.
 */
export function reportPeriod(view: ReportView, offset: number, today = todayInIndia()) {
  if (view === "week") {
    const t = new Date(`${today}T00:00:00Z`);
    // Monday as the first day, which is how the week reads in India.
    const back = (t.getUTCDay() + 6) % 7;
    const start = new Date(t);
    start.setUTCDate(t.getUTCDate() - back + offset * 7);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    const from = start.toISOString().slice(0, 10);
    const rawTo = end.toISOString().slice(0, 10);
    const to = rawTo > today ? today : rawTo;
    return { from, to, label: periodLabel(from, rawTo), view, offset };
  }
  const month = shiftMonth(today.slice(0, 7), offset);
  const span = monthSpan(month);
  return {
    from: span.from,
    to: span.to > today ? today : span.to,
    label: span.label,
    view,
    offset,
  };
}

export function parseView(v: unknown): ReportView {
  return v === "week" ? "week" : "month";
}

/** Only ever backwards, and never further than a few years. */
export function parseOffset(o: unknown): number {
  const n = Number(o);
  if (!Number.isFinite(n)) return 0;
  return Math.min(0, Math.max(-120, Math.trunc(n)));
}
