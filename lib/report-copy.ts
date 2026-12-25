import type { ReportData, Split } from "./types";
import { formatINR } from "./format";

/**
 * The one blunt sentence under each chart.
 *
 * Every line is worked out from the figures on the chart above it, and every
 * line is allowed to say nothing: with one month of entries there is usually
 * nothing honest to say beyond what the chart already shows, and a made-up
 * comparison would be worse than silence. `null` means draw no sentence.
 */

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const entries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;
const money = (n: number) => formatINR(Math.round(n));

/** What the database calls income that was entered without a source. */
const UNNAMED = "Not from a named source";

/** The months before this one that actually hold entries. */
function past(d: ReportData) {
  return d.series.slice(0, -1).filter((s) => s.expense > 0 || s.income > 0);
}
function thisMonth(d: ReportData) {
  return d.series[d.series.length - 1];
}

export function standTake(d: ReportData): string | null {
  const b = d.budget;
  if (!b) return null;
  const dayOfMonth = Math.max(1, b.pace.length);
  const total = new Date(b.end).getDate();
  const left = Math.max(0, total - dayOfMonth);
  const projected = b.spent * (total / Math.max(dayOfMonth, 1));
  if (b.spent > b.amount) {
    if (left === 0) return `You finished the month ${money(b.spent - b.amount)} over the family budget.`;
    return `You are ${money(b.spent - b.amount)} past the family budget with ${left} day${left === 1 ? "" : "s"} of the month left.`;
  }
  if (projected > b.amount * 1.03) {
    return `At this pace you finish the month about ${money(projected - b.amount)} over the family budget.`;
  }
  if (left === 0) return `You finished the month inside the family budget, with ${money(b.amount - b.spent)} unspent.`;
  return `You are inside the family budget, with ${money(b.amount - b.spent)} left for ${left} day${left === 1 ? "" : "s"}.`;
}

export function seriesTake(d: ReportData): string | null {
  const now = thisMonth(d);
  const before = past(d);
  if (!before.length) {
    if (now.income === 0 && now.expense === 0) return null;
    return `${keptLine(now)} From next month this chart grows a bar and starts telling you whether that is normal for you.`;
  }
  // Part of a month set against whole ones always looks like a saving.
  if (!d.month_over) return keptLine(now);
  const avgExp = before.reduce((s, x) => s + x.expense, 0) / before.length;
  const diff = now.expense - avgExp;
  if (Math.abs(diff) < avgExp * 0.08) {
    return `${keptLine(now)} Spending was about usual.`;
  }
  return diff > 0
    ? `${keptLine(now)} Spending was ${money(diff)} above your usual ${money(avgExp)}.`
    : `${keptLine(now)} You spent ${money(-diff)} less than your usual ${money(avgExp)}.`;
}

/** What was left of the month's income, said so that a shortfall reads as one. */
function keptLine(m: { income: number; expense: number }): string {
  const kept = m.income - m.expense;
  if (m.income === 0) return `${money(m.expense)} went out and no income is recorded for the month.`;
  if (kept < 0) return `${money(-kept)} more went out than came in.`;
  return `You kept ${money(kept)}, ${pct(kept, m.income)}% of what came in.`;
}

export function essentialTake(d: ReportData): string | null {
  return splitLine(d.essential, d.series.slice(0, -1).map((s) => s.nonessential_pct), "family spending");
}

/** The same question for the viewer's own Personal spending, on its own. */
export function personalTake(d: ReportData): string | null {
  const mine = d.personal[0]?.essential;
  if (!mine) return null;
  return splitLine(mine, d.series.slice(0, -1).map((s) => s.mine_nonessential_pct), "own personal spending");
}

function splitLine(split: Split, earlier: (number | null)[], what: string): string | null {
  const total = split.yes + split.no;
  if (total === 0) return null;
  const share = pct(split.no, total);
  const before = earlier.filter((p) => p !== null);
  // One earlier month is not yet a "usual".
  if (before.length < 2) {
    return `${share}% of your ${what} was things you chose rather than needed.`;
  }
  const avg = Math.round(before.reduce((s, x) => s + x, 0) / before.length);
  if (share > avg + 3) {
    return `${share}% of your ${what} was things you chose, not things you needed — up from your usual ${avg}%.`;
  }
  if (share < avg - 3) {
    return `${share}% of your ${what} was things you chose, down from your usual ${avg}%.`;
  }
  return `${share}% of your ${what} was things you chose rather than needed, which is about usual for you.`;
}

export function categoryTake(d: ReportData): string | null {
  if (!d.categories.length) return null;
  const top = d.categories[0];
  const chosen = d.categories.filter((c) => !c.essential);
  const biggestChosen = chosen[0];
  if (biggestChosen && biggestChosen.amount > top.amount * 0.4) {
    return `${top.name} leads, but ${biggestChosen.name} is the one worth a look: ${money(biggestChosen.amount)} across ${entries(biggestChosen.entries)}, and none of it was needed.`;
  }
  return `${top.name} is your biggest at ${money(top.amount)}, across ${entries(top.entries)}.`;
}

export function paceTake(d: ReportData): string | null {
  const b = d.budget;
  if (!b || b.pace.length < 2) return null;
  const total = new Date(b.end).getDate();
  const crossed = b.pace.findIndex((p, i) => p.total > (b.amount * (i + 1)) / total);
  if (crossed === -1) return `You have stayed under the even pace.`;
  const day = new Date(b.pace[crossed].date).getDate();
  const stillOver = b.pace[b.pace.length - 1].total > (b.amount * b.pace.length) / total;
  return stillOver
    ? `You crossed the even pace on the ${ordinal(day)} and have not come back under it.`
    : `You crossed the even pace on the ${ordinal(day)}, but you are back under it now.`;
}

export function whoTake(d: ReportData): string | null {
  const rows = d.who.filter((w) => w.amount > 0);
  if (rows.length < 2) return null;
  const total = rows.reduce((s, w) => s + w.amount, 0);
  const top = [...rows].sort((a, b) => b.amount - a.amount)[0];
  const share = pct(top.amount, total);
  if (share < 60) return `Fairly even between you. Neither person is the thing to look at — the pattern is.`;
  return `${top.name} spent ${share}% of the family money. Worth knowing, not worth an argument: it usually means who does the shopping.`;
}

export function smallTake(d: ReportData): string | null {
  const s = d.small_spends;
  // One or two of them is not a habit.
  if (s.count < 3) return null;
  const budget = d.budget?.amount ?? 0;
  const share = budget ? ` — ${pct(s.total, budget)}% of the family budget` : "";
  const bigger = d.categories.find((c) => c.amount < s.total);
  const than = bigger ? `, more than you spent on ${bigger.name.toLowerCase()}` : "";
  return `${s.count} family spends under ${money(d.small)} came to ${money(s.total)}${share}${than}. No single one looks like anything. Together they are where the bank balance goes.`;
}

export function interestTake(d: ReportData): string | null {
  const { paid, earned } = d.interest;
  if (paid === 0 && earned === 0) return null;
  const gap = paid - earned;
  if (gap > 0) {
    return `Your loans cost ${money(gap)} more than they earned.`;
  }
  if (gap < 0) return `The money you have lent earned ${money(-gap)} more than your own loans cost.`;
  return `Interest paid and interest earned came out level.`;
}

export function sourcesTake(d: ReportData): string | null {
  const mine = d.sources.mine;
  if (!mine.length) return null;
  const total = mine.reduce((s, x) => s + x.amount, 0);
  const top = mine[0];
  const share = pct(top.amount, total);
  if (mine.length === 1) return `Everything you earned came from one source.`;
  if (top.name === UNNAMED) {
    return `${money(top.amount)} of your income has no source on it. Pick one when you add income and this chart can say what earns.`;
  }
  if (share >= 70) {
    return `${share}% of your money is ${top.name.toLowerCase()}. The rest adds up to ${money(total - top.amount)}.`;
  }
  return `Your money comes from ${mine.length} sources, the biggest being ${top.name.toLowerCase()} at ${money(top.amount)}.`;
}

export function projectTake(d: ReportData): string | null {
  const done = d.projects.filter((p) => p.status !== "active");
  const running = d.projects.filter((p) => p.status === "active");
  if (!d.projects.length) return null;
  if (!done.length) {
    return running.length === 1
      ? `${running[0].name} is still running, so its bar is where it stands so far, not a final profit.`
      : `None of these is finished yet, so the bars show where each stands so far, not a final profit.`;
  }
  const best = [...done].sort((a, b) => b.profit - a.profit)[0];
  const tail = running.length ? ` ${running[0].name} is still running, so its bar is where it stands so far.` : "";
  return `${best.name} was your best at ${money(best.profit)}.${tail}`;
}

export function transferTake(d: ReportData): string | null {
  const t = d.transfers;
  if (t.count === 0) return null;
  const net = t.out - t.in;
  const dir = net === 0 ? "which comes out even" : `${money(Math.abs(net))} net ${net > 0 ? "out of" : "into"} your pocket`;
  return `${t.count} transfer${t.count === 1 ? "" : "s"}: ${money(t.out)} out, ${money(t.in)} in, ${dir}. None of it is spending, so it is in no total above.`;
}

export function untrackedTake(d: ReportData): string | null {
  if (d.untracked <= 0) return null;
  return `${money(d.untracked)} of what you had spent was not recorded until a balance check found it. Doing the check weekly keeps that number small.`;
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}
