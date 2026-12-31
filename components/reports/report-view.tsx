"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  IconChevronLeft,
  IconChevronRight,
  IconFileText,
  IconGripVertical,
  IconLayoutGrid,
} from "@tabler/icons-react";
import { formatINR, formatDayMonth } from "@/lib/format";
import type { ReportData, SmallSpends, Split } from "@/lib/types";
import { useRpc } from "@/components/use-rpc";
import { HeroFigure, Ring } from "@/components/ui";
import {
  DayGrid,
  GroupedBars,
  Legend,
  LineChart,
  ProfitBars,
  RankedBars,
  SplitBar,
  short,
  useTip,
  type Bind,
} from "./chart-kit";
import * as copy from "@/lib/report-copy";
import { CARD_NAMES, DEFAULT_ORDER, OTHER, OUT, SERIES, outParts } from "@/lib/report-cards";

/** The period in one card: what came in, what went out, what was kept. */
function PeriodHero({ data, label }: { data: ReportData; label: string }) {
  const m = data.series[data.series.length - 1];
  if (!m || (m.income === 0 && m.expense === 0)) return null;
  const kept = m.income - m.expense;
  const pct = m.income > 0 ? (kept / m.income) * 100 : 0;
  const before = data.series[data.series.length - 2];
  const change = before ? kept - (before.income - before.expense) : null;

  return (
    <div className="hero mb-3">
      <div className="flex items-center gap-4">
        <Ring
          pct={Math.max(0, pct)}
          label={`${Math.max(0, Math.round(pct))}%`}
          sub={kept >= 0 ? "kept" : "over"}
        />
        <div className="min-w-0">
          <div className="text-[12.5px] font-semibold hero-soft">
            {kept >= 0 ? `You kept in ${label}` : `You spent more than you earned in ${label}`}
          </div>
          <div className="text-[30px] font-extrabold num mt-0.5" style={{ letterSpacing: "-0.6px" }}>
            {formatINR(Math.abs(kept))}
          </div>
          {change !== null && before && (
            <div className="hero-chip mt-2">
              {change >= 0
                ? `${formatINR(Math.round(change))} more than ${before.label}`
                : `${formatINR(Math.round(-change))} less than ${before.label}`}
            </div>
          )}
        </div>
      </div>

      <div className="hero-rule grid grid-cols-3 gap-3 mt-3.5 pt-3">
        <HeroFigure k="Money in" v={formatINR(m.income)} />
        <HeroFigure k="Money out" v={formatINR(m.expense)} />
        <HeroFigure k="Kept" v={formatINR(kept)} accent />
      </div>
    </div>
  );
}

function Card({
  id,
  title,
  sub,
  take,
  editing,
  first,
  last,
  onHide,
  onMove,
  onGrip,
  lifted,
  children,
}: {
  id: string;
  title: string;
  sub?: string;
  take?: string | null;
  editing: boolean;
  first: boolean;
  last: boolean;
  onHide: () => void;
  onMove: (dir: -1 | 1) => void;
  onGrip: (e: React.PointerEvent) => void;
  lifted: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      data-card={id}
      className={`card p-4 mb-3 relative ${editing ? "pr-[54px] pb-[54px]" : ""}`}
      style={lifted ? { opacity: 0.6, boxShadow: "var(--shadow-modal)" } : undefined}
    >
      <div className="text-[15.5px] font-extrabold">{title}</div>
      {sub && <div className="text-[12.5px] font-semibold t-tertiary leading-snug mt-0.5">{sub}</div>}
      {children}
      {take && (
        <div className="text-[14.5px] font-semibold leading-relaxed mt-3.5 pt-3 border-t" style={{ borderColor: "var(--rule)" }}>
          {take}
        </div>
      )}
      {editing && (
        <>
          <button
            onClick={onHide}
            className="absolute top-2.5 right-[52px] text-[12px] font-bold px-2.5 py-[7px] rounded-lg border"
            style={{ border: "1.5px solid var(--track)", background: "var(--bg)" }}
          >
            Hide
          </button>
          <div
            onPointerDown={onGrip}
            role="button"
            aria-label={`Move ${title}`}
            tabIndex={0}
            className="absolute top-2.5 right-2.5 w-[34px] h-[34px] rounded-lg border flex items-center justify-center t-secondary"
            style={{ border: "1.5px solid var(--track)", background: "var(--bg)", touchAction: "none" }}
          >
            <IconGripVertical size={18} stroke={1.8} />
          </div>
          <div className="absolute bottom-2.5 right-2.5 flex gap-1.5">
            <button
              onClick={() => onMove(-1)}
              disabled={first}
              aria-label="Move up"
              className="w-[34px] h-[34px] rounded-lg border font-extrabold t-secondary disabled:opacity-35"
              style={{ border: "1.5px solid var(--track)", background: "var(--bg)" }}
            >
              ↑
            </button>
            <button
              onClick={() => onMove(1)}
              disabled={last}
              aria-label="Move down"
              className="w-[34px] h-[34px] rounded-lg border font-extrabold t-secondary disabled:opacity-35"
              style={{ border: "1.5px solid var(--track)", background: "var(--bg)" }}
            >
              ↓
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Essential against chosen, for one pot of money. */
function EssentialSplit({ split, bind }: { split: Split; bind: Bind }) {
  return (
    <>
      <SplitBar
        parts={[
          { value: split.yes, color: SERIES[2], tip: `Essential ${formatINR(split.yes)}` },
          { value: split.no, color: SERIES[1], tip: `Non-essential ${formatINR(split.no)}` },
        ]}
        bind={bind}
      />
      <Legend
        items={[
          { label: "Essential", color: SERIES[2], value: formatINR(split.yes) },
          { label: "Non-essential", color: SERIES[1], value: formatINR(split.no) },
        ]}
      />
    </>
  );
}

function ChosenTrend({ rows, bind }: { rows: { label: string; pct: number | null }[]; bind: Bind }) {
  const trend = rows.flatMap((r) => (r.pct === null ? [] : [{ label: r.label, pct: r.pct }]));
  if (trend.length < 2) return null;
  return (
    <div className="mt-4">
      <div className="text-[12.5px] font-semibold t-tertiary mb-1.5">The non-essential share, month by month</div>
      <LineChart
        points={trend.map((r) => r.pct)}
        labels={trend.map((r) => r.label)}
        format={(n) => `${Math.round(n)}%`}
        tips={trend.map((r) => `${r.label}: ${r.pct}% chosen`)}
        bind={bind}
      />
    </div>
  );
}

/** Small spends for one pot of money, a square per day. */
function SmallDays({ title, s, data, bind }: { title: string; s: SmallSpends; data: ReportData; bind: Bind }) {
  const days: { label: string; n: number; tip: string }[] = [];
  const end = new Date(data.to);
  for (let d = new Date(data.from); d <= end; d.setDate(d.getDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    const hit = s.days.find((x) => x.date === key);
    days.push({
      label: key,
      n: hit?.n ?? 0,
      tip: hit
        ? `${new Date(key).getDate()} — ${hit.n} small spend${hit.n === 1 ? "" : "s"}, ${formatINR(hit.amount)}`
        : `${new Date(key).getDate()} — none`,
    });
  }
  return (
    <div>
      <div className="flex items-end justify-between gap-3 mb-2.5">
        <div>
          <div className="text-[13px] font-bold t-secondary">{title}</div>
          <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">
            {s.count} {s.count === 1 ? "entry" : "entries"} under {formatINR(data.small)}
          </div>
        </div>
        <div className="text-[20px] font-bold num">{formatINR(s.total)}</div>
      </div>
      {s.count > 0 && <DayGrid days={days} bind={bind} />}
    </div>
  );
}

export default function ReportView({
  data,
  view,
  offset,
  label,
  printHref,
  canMark,
  meId,
  card,
}: {
  data: ReportData;
  view: "month" | "week";
  offset: number;
  label: string;
  printHref: string;
  meId?: string;
  /** One card on a page of its own, instead of the whole report. */
  card?: string;
  /** May mark which categories are essential. */
  canMark: boolean;
}) {
  const { call } = useRpc();
  const { bind, node: tipNode } = useTip();
  const [editing, setEditing] = useState(false);
  const [order, setOrder] = useState<string[]>(() => {
    const saved = (data.layout?.order ?? []).filter((k) => CARD_NAMES[k]);
    return [...saved, ...DEFAULT_ORDER.filter((k) => !saved.includes(k))];
  });
  const [hidden, setHidden] = useState<string[]>(() =>
    (data.layout?.hidden ?? []).filter((k) => CARD_NAMES[k]),
  );

  const persist = useCallback(
    (o: string[], h: string[]) => {
      void call("fp_set_report_layout", { p_layout: { order: o, hidden: h } });
    },
    [call],
  );

  /* ── Drag to reorder ────────────────────────────────────────────────
     Everything is measured ONCE, when the grip is pressed. While the
     finger moves, only a transform changes — nothing is re-laid out and
     no scroll or resize event is listened to, which is what used to lock
     the phone up. The order is committed on release. */
  const [lifted, setLifted] = useState<string | null>(null);
  const dragRef = useRef<{
    key: string;
    startY: number;
    boxes: { key: string; mid: number }[];
    target: number;
    el: HTMLElement | null;
  } | null>(null);

  const visible = useMemo(() => order.filter((k) => !hidden.includes(k)), [order, hidden]);

  const onGrip = (key: string) => (e: React.PointerEvent) => {
    e.preventDefault();
    const boxes = visible.map((k) => {
      const el = document.querySelector<HTMLElement>(`[data-card="${k}"]`);
      const r = el?.getBoundingClientRect();
      return { key: k, mid: r ? r.top + r.height / 2 : 0 };
    });
    dragRef.current = {
      key,
      startY: e.clientY,
      boxes,
      target: visible.indexOf(key),
      el: document.querySelector<HTMLElement>(`[data-card="${key}"]`),
    };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setLifted(key);
  };

  const onDragMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.el) d.el.style.transform = `translateY(${e.clientY - d.startY}px)`;
    let t = 0;
    for (const b of d.boxes) if (e.clientY > b.mid) t++;
    d.target = Math.min(Math.max(t, 0), d.boxes.length - 1);
  };

  const onDragEnd = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setLifted(null);
    if (!d) return;
    if (d.el) d.el.style.transform = "";
    const from = visible.indexOf(d.key);
    if (from === d.target) return;
    const nextVisible = [...visible];
    nextVisible.splice(from, 1);
    nextVisible.splice(d.target, 0, d.key);
    const next = [...nextVisible, ...order.filter((k) => hidden.includes(k))];
    setOrder(next);
    persist(next, hidden);
  };

  const move = (key: string, dir: -1 | 1) => {
    const i = visible.indexOf(key);
    const j = i + dir;
    if (j < 0 || j >= visible.length) return;
    const nextVisible = [...visible];
    [nextVisible[i], nextVisible[j]] = [nextVisible[j], nextVisible[i]];
    const next = [...nextVisible, ...order.filter((k) => hidden.includes(k))];
    setOrder(next);
    persist(next, hidden);
  };
  const hide = (key: string) => {
    const h = [...hidden, key];
    setHidden(h);
    persist(order, h);
  };
  const show = (key: string) => {
    const h = hidden.filter((k) => k !== key);
    setHidden(h);
    persist(order, h);
  };

  const href = (v: "month" | "week", o: number) => `/app/reports?v=${v}&o=${o}`;
  const hiddenFigures = data.income_hidden.length > 0;
  const nowSlice = data.series[data.series.length - 1];
  const nothingHere =
    !data.has_spending && (nowSlice?.income ?? 0) === 0;
  // Only the period that holds the very first entry is "your first".
  const isFirstPeriod =
    !!data.first_record && data.first_record >= data.from && data.first_record <= data.to;

  const body: Record<string, () => React.ReactNode> = {
    stand: () => {
      const b = data.budget;
      return (
        <>
          <div className="flex items-end justify-between gap-3 mt-3">
            <div>
              <div className="text-[13px] font-semibold t-secondary mb-1">Money on hand</div>
              <div className="text-[34px] font-bold num" style={{ letterSpacing: "-0.5px" }}>
                {data.money.amount === null ? "—" : formatINR(data.money.amount)}
              </div>
            </div>
            {b && (
              <span
                className={`badge ${b.spent > b.amount ? "red" : "green"}`}
                style={
                  b.spent > b.amount
                    ? { background: "var(--red-bg)", color: "var(--red)" }
                    : undefined
                }
              >
                {b.spent > b.amount ? "Over" : "Inside"} the budget
              </span>
            )}
          </div>
          <div className="text-[12.5px] font-semibold t-tertiary mt-2.5 leading-snug">
            {data.money.from === "check"
              ? `From your balance check${data.money.as_of ? ` on ${formatDayMonth(data.money.as_of)}` : ""}, plus everything recorded since.`
              : data.money.from === "accounts"
                ? "From your account balances. A weekly balance check makes this sharper."
                : "Add an account or do a balance check and this becomes a real figure."}
          </div>
          {copy.untrackedTake(data) && (
            <div className="text-[13px] font-semibold t-secondary mt-2.5 leading-relaxed">
              {copy.untrackedTake(data)}
            </div>
          )}
        </>
      );
    },

    series: () => (
      <div className="mt-3">
        <GroupedBars
          rows={data.series.map((s) => ({
            label: s.label,
            a: s.income,
            b: s.expense,
            parts: outParts(s),
            tip: `${s.label}: in ${formatINR(s.income)}, out ${formatINR(s.expense)} (family ${formatINR(s.family)}, personal ${formatINR(s.personal)})`,
          }))}
          bind={bind}
        />
        <Legend
          items={[
            { label: "Money in", color: "var(--green)" },
            { label: "Out: family", color: OUT.family },
            { label: "Out: personal", color: OUT.personal },
            { label: "Out: projects, budgets, interest", color: OUT.other },
          ]}
        />
      </div>
    ),

    essential: () => {
      const e = data.essential;
      if (e.yes + e.no === 0)
        return <div className="text-[14px] font-semibold t-tertiary mt-3">No family spending in this period.</div>;
      return (
        <div className="mt-3">
          <EssentialSplit split={e} bind={bind} />
          <ChosenTrend rows={data.series.map((s) => ({ label: s.label, pct: s.nonessential_pct }))} bind={bind} />
          {canMark && (
            <Link href="/app/family/categories" className="text-[13px] font-bold t-secondary underline mt-3 inline-block">
              Change which categories are essential
            </Link>
          )}
        </div>
      );
    },

    categories: () => {
      const rows = data.categories.slice(0, 9);
      if (!rows.length) return <div className="text-[14px] font-semibold t-tertiary mt-3">Nothing yet.</div>;
      return (
        <div className="mt-3">
          <RankedBars
            rows={rows.map((c) => ({
              label: c.name,
              value: c.amount,
              color: c.essential ? SERIES[2] : SERIES[1],
              tip: `${c.name}: ${formatINR(c.amount)} over ${c.entries} ${c.entries === 1 ? "entry" : "entries"} · ${c.essential ? "essential" : "non-essential"}`,
            }))}
            bind={bind}
          />
          <Legend
            items={[
              { label: "Essential", color: SERIES[2] },
              { label: "Non-essential", color: SERIES[1] },
            ]}
          />
        </div>
      );
    },

    pace: () => {
      const b = data.budget;
      if (!b)
        return (
          <div className="mt-3">
            <div className="text-[14px] font-semibold t-tertiary leading-relaxed">
              No family budget is set for this month, so there is no pace to show.
            </div>
            <Link href="/app/budgets/new" className="text-[13px] font-bold underline mt-2 inline-block">
              Set one
            </Link>
          </div>
        );
      return (
        <div className="mt-4">
          <div className="flex items-end justify-between gap-3 mb-3">
            <div className="text-[22px] font-bold num">{formatINR(b.spent)}</div>
            <div className="text-[13px] font-semibold t-secondary num">of {formatINR(b.amount)}</div>
          </div>
          <LineChart
            points={b.pace.map((p) => p.total)}
            labels={[new Date(b.start).getDate().toString(), new Date(b.end).getDate().toString()]}
            guide={b.amount}
            guideLabel={`Budget ${short(b.amount)}`}
            diagonal
            tips={b.pace.map((p) => `${new Date(p.date).getDate()} — ${formatINR(p.total)} spent so far`)}
            bind={bind}
          />
          <Legend
            items={[
              { label: "You", color: SERIES[0] },
              { label: "Even pace", color: "var(--text-tertiary)" },
            ]}
          />
        </div>
      );
    },

    who: () => {
      const rows = data.who
        .filter((w) => w.amount > 0)
        .sort((a, b) => (a.user_id === meId ? -1 : b.user_id === meId ? 1 : 0));
      if (!rows.length) return <div className="text-[14px] font-semibold t-tertiary mt-3">No family spending yet.</div>;
      const total = rows.reduce((s, w) => s + w.amount, 0);
      return (
        <div className="mt-3">
          <SplitBar
            parts={rows.map((w, i) => ({
              value: w.amount,
              color: SERIES[i % SERIES.length],
              tip: `${w.name}: ${formatINR(w.amount)} · ${Math.round((w.amount / total) * 100)}%`,
            }))}
            bind={bind}
          />
          <Legend
            items={rows.map((w, i) => ({
              label: w.name,
              color: SERIES[i % SERIES.length],
              value: formatINR(w.amount),
            }))}
          />
        </div>
      );
    },

    small: () => (
      <div className="mt-3 flex flex-col gap-4">
        <SmallDays title="Family" s={data.small_spends} data={data} bind={bind} />
        <SmallDays title="Your personal" s={data.my_small_spends} data={data} bind={bind} />
      </div>
    ),

    interest: () => {
      const { paid, earned } = data.interest;
      const max = Math.max(paid, earned, 1);
      if (paid === 0 && earned === 0)
        return (
          <div className="text-[14px] font-semibold t-tertiary mt-3 leading-relaxed">
            No loan interest went either way this period.
          </div>
        );
      return (
        <div className="mt-3.5">
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <span className="text-[13px] font-semibold t-secondary">Paid on money you took</span>
            <span className="text-[13px] font-bold num t-red">{formatINR(paid)}</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(paid / max) * 100}%`, background: "var(--red)" }} />
          </div>
          <div className="flex items-center justify-between gap-3 mt-3 mb-1.5">
            <span className="text-[13px] font-semibold t-secondary">Earned on money you gave</span>
            <span className="text-[13px] font-bold num t-green">{formatINR(earned)}</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(earned / max) * 100}%`, background: "var(--green)" }} />
          </div>
        </div>
      );
    },

    sources: () => (
      <div className="mt-3">
        {data.sources.mine.length ? (
          <RankedBars
            rows={data.sources.mine.map((s) => ({
              label: s.name,
              value: s.amount,
              color: "var(--green)",
              tip: `${s.name}: ${formatINR(s.amount)}`,
            }))}
            bind={bind}
          />
        ) : (
          <div className="text-[14px] font-semibold t-tertiary">No income recorded in this period.</div>
        )}
        {data.sources.others.filter((o) => o.total !== 0).map((o) => (
          <div key={o.user_id} className="mt-3.5 pt-3 border-t" style={{ borderColor: "var(--border)" }}>
            {o.view === "full" && o.items?.length ? (
              <>
                <div className="text-[13px] font-bold t-secondary mb-2">{o.name}</div>
                <RankedBars
                  rows={o.items.map((s) => ({
                    label: s.name,
                    value: s.amount,
                    color: SERIES[4],
                    tip: `${o.name} — ${s.name}: ${formatINR(s.amount)}`,
                  }))}
                  bind={bind}
                />
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13.5px] font-bold">{o.name}</span>
                  <span className="text-[13.5px] font-extrabold num">
                    {o.total === null ? (o.view === "none" ? "Not shown" : "In the month only") : formatINR(o.total)}
                  </span>
                </div>
                <div className="text-[12.5px] font-semibold t-tertiary mt-1.5 leading-snug">
                  {o.total === null && o.view === "total"
                    ? `${o.name} shares a total for the month, so a week leaves it out.`
                    : o.total === null
                    ? `${o.name} keeps their entries private, so their income is left out of every figure here rather than hidden inside one.`
                    : "Total only. No figure on this screen is built out of one of their entries."}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    ),

    projects: () => {
      const moved = data.projects.filter((p) => p.income > 0 || p.spent > 0);
      if (!moved.length)
        return (
          <div className="text-[14px] font-semibold t-tertiary mt-3 leading-relaxed">
            {data.projects.length
              ? "No money has gone through a project yet."
              : "No projects yet. A poultry batch, a trip or a build is a project."}
          </div>
        );
      return (
        <div className="mt-3.5">
          <ProfitBars
            rows={moved.map((p) => ({
              label: p.name.length > 9 ? p.name.slice(0, 8) + "…" : p.name,
              value: p.status === "active" ? -(p.spent - p.income) : p.profit,
              running: p.status === "active",
              tip:
                p.status === "active"
                  ? `${p.name}: running · ${formatINR(p.income)} in, ${formatINR(p.spent)} spent`
                  : `${p.name}: ${p.profit >= 0 ? "profit" : "loss"} ${formatINR(Math.abs(p.profit))}`,
            }))}
            bind={bind}
          />
          <Legend
            items={[
              { label: "Closed", color: SERIES[2] },
              { label: "Still running", color: OTHER },
            ]}
          />
        </div>
      );
    },

    personal: () => (
      <div className="mt-1.5">
        {data.personal.map((p, i) => (
          <div key={p.user_id} className={i ? "border-t mt-2.5 pt-1" : ""} style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center justify-between gap-3 py-2">
              <span className="text-[14px] font-bold">{p.name}</span>
              <span className="text-[14px] font-extrabold num">
                {p.amount === null ? (
                  <span className="t-tertiary font-semibold text-[13px]">
                    {p.privacy === "private" ? "Not shown" : "In the month only"}
                  </span>
                ) : (
                  formatINR(p.amount)
                )}
              </span>
            </div>
            {p.essential && p.essential.yes + p.essential.no > 0 && (
              <EssentialSplit split={p.essential} bind={bind} />
            )}
            {i === 0 && (
              <ChosenTrend rows={data.series.map((s) => ({ label: s.label, pct: s.mine_nonessential_pct }))} bind={bind} />
            )}
          </div>
        ))}
      </div>
    ),

    transfers: () =>
      data.transfers.count === 0 ? (
        <div className="text-[14px] font-semibold t-tertiary mt-3">
          You moved no money to or from anyone in the family this period.
        </div>
      ) : (
      <div className="mt-3">
        <div className="flex items-center justify-between gap-3 py-1.5">
          <span className="text-[13.5px] font-semibold t-secondary">Out of your pocket</span>
          <span className="text-[14px] font-bold num">{formatINR(data.transfers.out)}</span>
        </div>
        <div className="flex items-center justify-between gap-3 py-1.5">
          <span className="text-[13.5px] font-semibold t-secondary">Into your pocket</span>
          <span className="text-[14px] font-bold num">{formatINR(data.transfers.in)}</span>
        </div>
      </div>
    ),
  };

  const subs: Record<string, string> = {
    series: "Last 6 months. Family and personal are separate parts of the money out.",
    essential: "Family spending only. Your personal spending has its own, under Personal spending.",
    categories: "Family spending, biggest first. Colour says essential or not.",
    pace: "What you have spent, against spending it evenly",
    who: "Family spending only. Personal spends are never in here.",
    small: "Family and your own, counted apart. Each square is a day, darker means more of them.",
    interest: "What your loans cost, against what they earn",
    sources: "Your sources, biggest first",
    projects: "Profit when a project is closed. Grey means still running.",
    personal: "Never part of family spending or the family budget. Each person chooses what the other sees.",
    transfers: "Not spending — money changing pockets",
  };
  const takes: Record<string, string | null> = {
    stand: copy.standTake(data),
    series: copy.seriesTake(data),
    essential: copy.essentialTake(data),
    categories: copy.categoryTake(data),
    pace: copy.paceTake(data),
    who: copy.whoTake(data),
    small: copy.smallTake(data),
    interest: copy.interestTake(data),
    sources: copy.sourcesTake(data),
    projects: copy.projectTake(data),
    personal: copy.personalTake(data),
    transfers: copy.transferTake(data),
  };

  /* ── Each card, folded to one line ──────────────────────────────────
     A closed row carries the card's name, a small picture of its shape
     and one number, so the whole report reads at a glance. Tapping one
     opens it on a page of its own rather than pushing the rest down. */
  const budgetNow = data.budget;
  const pacePct = budgetNow && budgetNow.amount > 0 ? budgetNow.spent / budgetNow.amount : null;
  const essentialTotal = data.essential.yes + data.essential.no;
  const topCategory = data.categories[0] ?? null;
  const categoriesTotal = data.categories.reduce((s, c) => s + c.amount, 0);
  const whoRanked = data.who.filter((w) => w.amount > 0).sort((a, b) => b.amount - a.amount);
  const whoTotal = whoRanked.reduce((s, w) => s + w.amount, 0);
  const myPersonal = data.personal.find((p) => p.user_id === meId) ?? null;
  const topSource = data.sources.mine[0] ?? null;
  const sourcesTotal = data.sources.mine.reduce((s, x) => s + x.amount, 0);
  const movedProjects = data.projects.filter((p) => p.income > 0 || p.spent > 0);
  const runningProjects = movedProjects.filter((p) => p.status === "active").length;
  const closedProfit = movedProjects
    .filter((p) => p.status !== "active")
    .reduce((s, p) => s + p.profit, 0);

  const summaries: Record<
    string,
    { value: string; tone?: "good" | "warn"; glyph?: React.ReactNode }
  > = {
    stand: { value: data.money.amount === null ? "—" : formatINR(data.money.amount) },
    series: {
      value: `${formatINR(nowSlice?.expense ?? 0)} out`,
      glyph: <MiniBars values={data.series.slice(-4).map((s) => s.expense)} />,
    },
    essential: {
      value:
        essentialTotal > 0
          ? `${Math.round((data.essential.yes / essentialTotal) * 100)}% essential`
          : "Nothing yet",
      glyph:
        essentialTotal > 0 ? (
          <MiniSplit
            parts={[
              { value: data.essential.yes, color: SERIES[2] },
              { value: data.essential.no, color: SERIES[1] },
            ]}
          />
        ) : null,
    },
    categories: {
      value: topCategory ? `${topCategory.name} ${formatINR(topCategory.amount)}` : "Nothing yet",
      glyph:
        topCategory && categoriesTotal > 0 ? (
          <MiniFill
            pct={topCategory.amount / categoriesTotal}
            color={topCategory.essential ? SERIES[2] : SERIES[1]}
          />
        ) : null,
    },
    pace: {
      value:
        pacePct === null
          ? "No budget set"
          : pacePct > 1
            ? `${Math.round((pacePct - 1) * 100)}% over`
            : `${Math.round((1 - pacePct) * 100)}% left`,
      tone: pacePct === null ? undefined : pacePct > 1 ? "warn" : "good",
      glyph:
        pacePct === null ? null : (
          <MiniFill pct={pacePct} color={pacePct > 1 ? "var(--red)" : "var(--green)"} />
        ),
    },
    who: {
      value: whoRanked.length
        ? `${whoRanked[0].name} ${Math.round((whoRanked[0].amount / (whoTotal || 1)) * 100)}%`
        : "Nothing yet",
      glyph: whoRanked.length ? (
        <MiniSplit
          parts={whoRanked.map((w, i) => ({ value: w.amount, color: SERIES[i % SERIES.length] }))}
        />
      ) : null,
    },
    personal: {
      value: myPersonal && myPersonal.amount !== null ? formatINR(myPersonal.amount) : "Not shown",
    },
    small: {
      value: data.small_spends.count ? `${formatINR(data.small_spends.total)} family` : "None",
    },
    interest: {
      value:
        data.interest.paid > 0
          ? `${formatINR(data.interest.paid)} paid`
          : data.interest.earned > 0
            ? `${formatINR(data.interest.earned)} earned`
            : "None",
      tone: data.interest.paid > 0 ? "warn" : data.interest.earned > 0 ? "good" : undefined,
    },
    sources: {
      value:
        topSource && sourcesTotal > 0
          ? `${topSource.name} ${Math.round((topSource.amount / sourcesTotal) * 100)}%`
          : "No income",
    },
    projects: {
      value: !movedProjects.length
        ? "None yet"
        : runningProjects
          ? `${runningProjects} running`
          : `${closedProfit >= 0 ? "+" : "−"}${formatINR(Math.abs(closedProfit))}`,
      tone:
        !movedProjects.length || runningProjects
          ? undefined
          : closedProfit >= 0
            ? "good"
            : "warn",
    },
    transfers: {
      value:
        data.transfers.count === 0
          ? "None"
          : data.transfers.out > 0
            ? `${formatINR(data.transfers.out)} out`
            : `${formatINR(data.transfers.in)} in`,
    },
  };

  const cardHref = (k: string) => `/app/reports/${k}?v=${view}&o=${offset}`;
  const at = card ? visible.indexOf(card) : -1;
  const prevKey = at > 0 ? visible[at - 1] : null;
  const nextKey = at >= 0 && at < visible.length - 1 ? visible[at + 1] : null;

  /* One card, on a page of its own. */
  if (card) {
    return (
      <div>
        <div className="flex items-center justify-between gap-3 px-5 pb-3">
          <span className="text-[12.5px] font-bold t-tertiary truncate">{label}</span>
          <a
            href={printHref}
            target="_blank"
            rel="noopener"
            className="text-[12.5px] font-bold shrink-0"
            style={{ color: "var(--ink-text)" }}
          >
            Save as PDF
          </a>
        </div>

        <div className="px-5">
          <Card
            id={card}
            title={CARD_NAMES[card]}
            sub={subs[card]}
            take={takes[card]}
            editing={false}
            first
            last
            onHide={() => {}}
            onMove={() => {}}
            onGrip={() => {}}
            lifted={false}
          >
            {body[card]?.()}
          </Card>

          <div className="flex gap-2 mb-6">
            {prevKey ? (
              <Link href={cardHref(prevKey)} className="card p-3 flex-1 min-w-0 flex items-center gap-2">
                <IconChevronLeft size={16} stroke={2} className="t-tertiary shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[10.5px] font-bold t-tertiary">PREVIOUS</span>
                  <span className="block text-[12.5px] font-bold truncate">{CARD_NAMES[prevKey]}</span>
                </span>
              </Link>
            ) : (
              <span className="flex-1" />
            )}
            {nextKey ? (
              <Link
                href={cardHref(nextKey)}
                className="card p-3 flex-1 min-w-0 flex items-center justify-end gap-2 text-right"
              >
                <span className="min-w-0">
                  <span className="block text-[10.5px] font-bold t-tertiary">NEXT</span>
                  <span className="block text-[12.5px] font-bold truncate">{CARD_NAMES[nextKey]}</span>
                </span>
                <IconChevronRight size={16} stroke={2} className="t-tertiary shrink-0" />
              </Link>
            ) : (
              <span className="flex-1" />
            )}
          </div>
        </div>
        {tipNode}
      </div>
    );
  }

  /* The report itself: everything closed. */
  return (
    <div onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
      {/* one slim line: the period, and nothing else */}
      <div className="flex items-center gap-2 px-5 pb-3">
        <Link href={href(view, offset - 1)} className="icon-btn !w-9 !h-9" aria-label="Earlier">
          <IconChevronLeft size={17} stroke={2} />
        </Link>
        <div className="flex-1 min-w-0 text-center">
          <div className="text-[15px] font-extrabold truncate">{label}</div>
        </div>
        <Link
          href={href(view, offset + 1)}
          className={`icon-btn !w-9 !h-9 ${offset >= 0 ? "pointer-events-none opacity-35" : ""}`}
          aria-label="Later"
          aria-disabled={offset >= 0}
        >
          <IconChevronRight size={17} stroke={2} />
        </Link>
        <div className="segmented shrink-0">
          {(["month", "week"] as const).map((v) => (
            <Link key={v} href={href(v, 0)} className={`seg !py-[7px] !px-2.5 !text-[12.5px] ${view === v ? "active" : ""}`}>
              {v === "month" ? "Month" : "Week"}
            </Link>
          ))}
        </div>
      </div>

      <div className="px-5">
        <PeriodHero data={data} label={label} />

        {hiddenFigures && (
          <div className="nudge !mb-3">
            <div className="nudge-head !mb-0">
              <p>
                {`${data.income_hidden.join(" and ")} ${data.income_hidden.length === 1 ? "keeps" : "keep"} their entries private, so the family figures below leave them out rather than hide them inside a total.`}
              </p>
            </div>
          </div>
        )}

        {nothingHere ? (
          <div className="text-[13px] font-semibold t-tertiary leading-relaxed mb-3">
            {`Nothing was recorded in this ${view === "week" ? "week" : "month"}.`}
          </div>
        ) : isFirstPeriod && data.months_of_data <= 1 ? (
          <div className="text-[13px] font-semibold t-tertiary leading-relaxed mb-3">
            {`This is your first ${view === "week" ? "week" : "month"} of entries, so nothing here is compared with anything yet. The comparisons start from the next one.`}
          </div>
        ) : null}

        {editing && hidden.length > 0 && (
          <div className="mb-3">
            <div className="text-[12.5px] font-semibold t-secondary mb-2">Hidden — tap to bring back</div>
            {hidden.map((k) => (
              <button
                key={k}
                onClick={() => show(k)}
                className="inline-flex items-center text-[12.5px] font-bold px-3 py-2 rounded-full mr-1.5 mb-1.5 t-secondary"
                style={{ border: "1.5px dashed var(--dashed)" }}
              >
                + {CARD_NAMES[k]}
              </button>
            ))}
          </div>
        )}

        {visible.map((k, i) => (
          <Row
            key={k}
            id={k}
            title={CARD_NAMES[k]}
            href={cardHref(k)}
            value={summaries[k]?.value ?? ""}
            tone={summaries[k]?.tone}
            glyph={summaries[k]?.glyph}
            editing={editing}
            first={i === 0}
            last={i === visible.length - 1}
            onHide={() => hide(k)}
            onMove={(dir) => move(k, dir)}
            onGrip={onGrip(k)}
            lifted={lifted === k}
          />
        ))}

        <div className="flex gap-2 mt-4 mb-6">
          <button onClick={() => setEditing((v) => !v)} className={`btn flex-1 ${editing ? "btn-primary" : "btn-secondary"}`}>
            <IconLayoutGrid size={17} stroke={1.8} />
            {editing ? "Done" : "Arrange"}
          </button>
          <a href={printHref} target="_blank" rel="noopener" className="btn btn-secondary flex-1">
            <IconFileText size={17} stroke={1.8} />
            Save as PDF
          </a>
        </div>
      </div>
      {tipNode}
    </div>
  );
}

/** A card folded to one line. A link normally; while arranging, its controls. */
function Row({
  id,
  title,
  href,
  value,
  tone,
  glyph,
  editing,
  first,
  last,
  onHide,
  onMove,
  onGrip,
  lifted,
}: {
  id: string;
  title: string;
  href: string;
  value: string;
  tone?: "good" | "warn";
  glyph?: React.ReactNode;
  editing: boolean;
  first: boolean;
  last: boolean;
  onHide: () => void;
  onMove: (dir: -1 | 1) => void;
  onGrip: (e: React.PointerEvent) => void;
  lifted: boolean;
}) {
  const lift = lifted ? { opacity: 0.6, boxShadow: "var(--shadow-modal)" } : undefined;

  if (editing) {
    return (
      <div data-card={id} className="card flex items-center gap-2 px-3 py-2.5 mb-2" style={lift}>
        <span className="text-[13.5px] font-bold flex-1 min-w-0 truncate">{title}</span>
        <button
          onClick={onHide}
          className="text-[12px] font-bold px-2.5 py-[7px] rounded-lg t-secondary"
          style={{ border: "1.5px solid var(--track)", background: "var(--bg)" }}
        >
          Hide
        </button>
        <button
          onClick={() => onMove(-1)}
          disabled={first}
          aria-label={`Move ${title} up`}
          className="w-[32px] h-[32px] rounded-lg font-extrabold t-secondary disabled:opacity-35"
          style={{ border: "1.5px solid var(--track)", background: "var(--bg)" }}
        >
          ↑
        </button>
        <button
          onClick={() => onMove(1)}
          disabled={last}
          aria-label={`Move ${title} down`}
          className="w-[32px] h-[32px] rounded-lg font-extrabold t-secondary disabled:opacity-35"
          style={{ border: "1.5px solid var(--track)", background: "var(--bg)" }}
        >
          ↓
        </button>
        <div
          onPointerDown={onGrip}
          role="button"
          aria-label={`Drag ${title}`}
          tabIndex={0}
          className="w-[32px] h-[32px] rounded-lg flex items-center justify-center t-secondary"
          style={{ border: "1.5px solid var(--track)", background: "var(--bg)", touchAction: "none" }}
        >
          <IconGripVertical size={17} stroke={1.8} />
        </div>
      </div>
    );
  }

  return (
    <Link data-card={id} href={href} className="card flex items-center gap-2.5 px-3.5 py-3 mb-2">
      <span className="text-[13.5px] font-bold flex-1 min-w-0 truncate">{title}</span>
      {glyph}
      <span
        className={`text-[12.5px] font-bold num shrink-0 ${tone === "good" ? "t-green" : tone === "warn" ? "t-red" : ""}`}
      >
        {value}
      </span>
      <IconChevronRight size={15} stroke={2} className="t-tertiary shrink-0" />
    </Link>
  );
}

/** The last few months, as a thumbnail. */
function MiniBars({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  return (
    <span className="flex items-end gap-[2px] h-[14px] shrink-0" aria-hidden="true">
      {values.map((v, i) => (
        <span
          key={i}
          style={{
            width: 4,
            height: Math.max(3, (v / max) * 14),
            background: i === values.length - 1 ? SERIES[0] : "var(--p1-soft)",
            borderRadius: 2,
          }}
        />
      ))}
    </span>
  );
}

/** Two or more parts of one whole, as a thumbnail. */
function MiniSplit({ parts }: { parts: { value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <span className="flex h-[7px] w-[46px] rounded-full overflow-hidden shrink-0" aria-hidden="true">
      {parts.map((p, i) => (
        <span key={i} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
      ))}
    </span>
  );
}

/** How far along something is, as a thumbnail. */
function MiniFill({ pct, color }: { pct: number; color: string }) {
  return (
    <span
      className="block w-[46px] h-[7px] rounded-full shrink-0"
      style={{ background: "var(--track)" }}
      aria-hidden="true"
    >
      <span
        className="block h-full rounded-full"
        style={{ width: `${Math.min(100, Math.max(4, pct * 100))}%`, background: color }}
      />
    </span>
  );
}
