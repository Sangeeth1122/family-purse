"use client";

import { SERIES, OTHER } from "@/lib/report-cards";
import { useState } from "react";
import { formatINR } from "@/lib/format";

/* ──────────────────────────────────────────────────────────────────────
   The pieces every chart on the report is built from.

   The series colours are deliberately NOT the category swatches used when
   you pick a colour for a category. Those six sit too close together to be
   told apart in a chart — two of them are all but identical to a colour-blind
   reader. These six were checked for separation against this background.

   --good / --warn / --red are kept for status only (money in, money out,
   over budget) and never used as a series colour.
   ────────────────────────────────────────────────────────────────────── */

/** ₹1,23,456 → ₹1.2L, ₹12k. Axis and in-chart labels only. */
export function short(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "−" : "";
  if (a >= 100000) return `${s}₹${(a / 100000).toFixed(a >= 1000000 ? 0 : 1)}L`;
  if (a >= 1000) return `${s}₹${Math.round(a / 1000)}k`;
  return `${s}₹${Math.round(a)}`;
}

/** A bar with its far end rounded and its base square on the axis. */
function barPath(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, w / 2, h);
  return `M${x} ${y + h} L${x} ${y + rr} Q${x} ${y} ${x + rr} ${y} L${x + w - rr} ${y} Q${x + w} ${y} ${x + w} ${y + rr} L${x + w} ${y + h} Z`;
}
function hBarPath(x: number, y: number, w: number, h: number, r = 4) {
  const rr = Math.min(r, h / 2, w);
  return `M${x} ${y} L${x + w - rr} ${y} Q${x + w} ${y} ${x + w} ${y + rr} L${x + w} ${y + h - rr} Q${x + w} ${y + h} ${x + w - rr} ${y + h} L${x} ${y + h} Z`;
}

/** One tooltip for the whole report, moved to wherever was last touched. */
export function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const bind = (text: string) => ({
    onPointerDown: (e: React.PointerEvent) => setTip({ x: e.clientX, y: e.clientY, text }),
    onPointerMove: (e: React.PointerEvent) =>
      e.pointerType === "mouse" && setTip({ x: e.clientX, y: e.clientY, text }),
    onPointerEnter: (e: React.PointerEvent) =>
      e.pointerType === "mouse" && setTip({ x: e.clientX, y: e.clientY, text }),
    onPointerLeave: () => setTip(null),
    onPointerUp: () => window.setTimeout(() => setTip(null), 1600),
    style: { cursor: "pointer" as const },
  });
  const node = tip ? (
    <div
      className="fixed z-[70] px-[11px] py-2 rounded-lg text-[12.5px] font-bold num pointer-events-none"
      style={{
        left: Math.min(Math.max(10, tip.x - 90), (typeof window === "undefined" ? 360 : window.innerWidth) - 190),
        top: Math.max(8, tip.y - 52),
        background: "var(--text)",
        color: "var(--bg)",
        boxShadow: "var(--shadow-modal)",
        maxWidth: 180,
      }}
    >
      {tip.text}
    </div>
  ) : null;
  return { bind, node };
}

/** Charts take their tooltip binder from the screen. A server-rendered page
 *  (the printable report) passes none — a function cannot cross that line —
 *  and the charts simply draw without hover. */
export type Bind = (text: string) => Record<string, unknown>;
const noBind: Bind = () => ({});

/* ── Grouped bars: income against expenses ─────────────────────────── */
export function GroupedBars({
  rows,
  bind = noBind,
}: {
  /** `parts` stacks the second bar from the bottom up; they add up to `b`. */
  rows: { label: string; a: number; b: number; parts: { value: number; color: string }[]; tip: string }[];
  bind?: Bind;
}) {
  const W = 320;
  const H = 150;
  const pad = 26;
  const n = rows.length;
  const step = (W - pad) / n;
  const bw = Math.min(26, (step - 8) / 2);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.a, r.b))) * 1.08;
  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full block" style={{ overflow: "visible" }} role="img">
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <line key={f} x1={pad} x2={W} y1={H - f * H} y2={H - f * H} stroke="var(--grid-ink)" strokeWidth={1} />
      ))}
      <text className="r-ax" x={0} y={10}>{short(max)}</text>
      <text className="r-ax" x={0} y={H}>0</text>
      {rows.map((r, i) => {
        const cx = pad + step * i + step / 2;
        const ha = (r.a / max) * H;
        const hb = (r.b / max) * H;
        return (
          <g key={r.label + i}>
            {ha > 0.5 && <path d={barPath(cx - bw - 2, H - ha, bw, ha)} fill="var(--green)" />}
            {r.parts.map((p, j) => {
              const below = r.parts.slice(0, j).reduce((s, q) => s + q.value, 0);
              const h = (p.value / max) * H;
              const isTop = r.parts.slice(j + 1).every((q) => q.value <= 0);
              return (
                h > 0.5 && (
                  <path key={j} d={barPath(cx + 2, H - (below / max) * H - h, bw, h, isTop ? 4 : 0)} fill={p.color} />
                )
              );
            })}
            <text className="r-ax" x={cx} y={H + 15} textAnchor="middle">{r.label}</text>
            {i === n - 1 && (
              <>
                <text className="r-vl" x={cx - bw / 2 - 2} y={H - ha - 6} textAnchor="middle">{short(r.a)}</text>
                <text className="r-vl" x={cx + bw / 2 + 2} y={H - hb - 6} textAnchor="middle">{short(r.b)}</text>
              </>
            )}
            <rect x={cx - bw - 4} y={0} width={bw * 2 + 8} height={H} fill="transparent" {...bind(r.tip)} />
          </g>
        );
      })}
    </svg>
  );
}

/* ── One bar split in two, for essential / who spent ───────────────── */
export function SplitBar({
  parts,
  bind = noBind,
  height = 30,
}: {
  parts: { value: number; color: string; tip: string }[];
  bind?: Bind;
  height?: number;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  // Each part's left edge is the sum of the ones before it, worked out up
  // front so nothing is mutated while React is rendering.
  const lefts = parts.reduce<number[]>((acc, p, i) => {
    acc.push(i === 0 ? 0 : acc[i - 1] + (parts[i - 1].value / total) * 316);
    return acc;
  }, []);
  return (
    <svg viewBox={`0 0 316 ${height}`} preserveAspectRatio="none" height={height} className="w-full block" role="img">
      {parts.map((p, i) => {
        const w = (p.value / total) * 316;
        const drawn = Math.max(0, w - (i ? 2 : 0));
        const left = lefts[i] + (i ? 2 : 0);
        return (
          <g key={i}>
            {drawn > 0.5 && <path d={hBarPath(left, 0, drawn, height)} fill={p.color} />}
            <rect x={left} y={0} width={Math.max(drawn, 1)} height={height} fill="transparent" {...bind(p.tip)} />
          </g>
        );
      })}
    </svg>
  );
}

/* ── Ranked horizontal bars: categories, income sources ────────────── */
export function RankedBars({
  rows,
  bind = noBind,
}: {
  rows: { label: string; value: number; color: string; tip: string }[];
  bind?: Bind;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const rowH = 34;
  return (
    <svg viewBox={`0 0 320 ${Math.max(rowH, rows.length * rowH)}`} className="w-full block" style={{ overflow: "visible" }} role="img">
      {rows.map((r, i) => {
        const y = i * rowH;
        const w = (r.value / max) * 190;
        return (
          <g key={r.label + i}>
            <text className="r-cat" x={0} y={y + 15}>{r.label}</text>
            {w > 0.5 && <path d={hBarPath(0, y + 20, w, 9)} fill={r.color} />}
            <text className="r-vl" x={w + 7} y={y + 28}>{formatINR(r.value)}</text>
            <rect x={0} y={y} width={320} height={rowH} fill="transparent" {...bind(r.tip)} />
          </g>
        );
      })}
    </svg>
  );
}

/* ── A line, for budget pace and the non-essential share ───────────── */
export function LineChart({
  points,
  labels,
  guide,
  guideLabel,
  diagonal,
  format = short,
  bind = noBind,
  tips,
}: {
  points: number[];
  labels?: string[];
  /** A flat reference line, such as the budget. */
  guide?: number;
  guideLabel?: string;
  /** Straight line from zero to the guide: spending it evenly. */
  diagonal?: boolean;
  format?: (n: number) => string;
  bind?: Bind;
  tips: string[];
}) {
  const W = 316;
  const H = 110;
  const lo = Math.min(0, ...points);
  const hi = Math.max(1, guide ?? 0, ...points) * 1.08;
  const n = Math.max(points.length, 2);
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const d = points.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join(" ");
  const lastX = x(points.length - 1);
  const lastY = y(points[points.length - 1] ?? 0);
  return (
    <svg viewBox={`0 0 ${W} ${H + 20}`} className="w-full block" style={{ overflow: "visible" }} role="img">
      {guide !== undefined && (
        <>
          <line x1={0} x2={W} y1={y(guide)} y2={y(guide)} stroke="var(--red)" strokeWidth={1.5} strokeDasharray="4 4" />
          <text className="r-vl" x={0} y={y(guide) - 7} style={{ fill: "var(--red)" }}>{guideLabel}</text>
        </>
      )}
      {diagonal && guide !== undefined && (
        <line x1={0} x2={W} y1={y(0)} y2={y(guide)} stroke="var(--text-tertiary)" strokeWidth={1.5} strokeDasharray="2 4" />
      )}
      {points.length > 1 && (
        <path d={d} fill="none" stroke={SERIES[0]} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {points.length > 0 && (
        <>
          <circle cx={lastX} cy={lastY} r={4.5} fill={SERIES[0]} stroke="var(--card)" strokeWidth={2} />
          <text
            className="r-vl"
            x={lastX > W * 0.8 ? lastX - 7 : lastX + 7}
            y={lastY + (lastX > W * 0.8 ? -9 : 4)}
            textAnchor={lastX > W * 0.8 ? "end" : "start"}
          >
            {format(points[points.length - 1])}
          </text>
        </>
      )}
      {points.map((_, i) => (
        <rect key={i} x={x(i) - W / n / 2} y={0} width={W / n} height={H} fill="transparent" {...bind(tips[i] ?? "")} />
      ))}
      {labels?.map((l, i) => (
        <text
          key={l + i}
          className="r-ax"
          x={labels.length === points.length ? x(i) : (i / Math.max(labels.length - 1, 1)) * W}
          y={H + 14}
          textAnchor={i === 0 ? "start" : i === labels.length - 1 ? "end" : "middle"}
        >
          {l}
        </text>
      ))}
    </svg>
  );
}

/* ── Day squares: where the small spends fell ──────────────────────── */
export function DayGrid({
  days,
  bind = noBind,
}: {
  days: { label: string; n: number; tip: string }[];
  bind?: Bind;
}) {
  const cols = 7;
  const cell = 38;
  const gap = 5;
  const rows = Math.ceil(days.length / cols) || 1;
  const max = Math.max(1, ...days.map((d) => d.n));
  return (
    <svg
      viewBox={`0 0 ${cols * (cell + gap) - gap} ${rows * (cell + gap) - gap}`}
      className="w-full block"
      style={{ maxWidth: cols * (cell + gap) - gap }}
      role="img"
    >
      {days.map((d, i) => (
        <rect
          key={i}
          x={(i % cols) * (cell + gap)}
          y={Math.floor(i / cols) * (cell + gap)}
          width={cell}
          height={cell}
          rx={6}
          fill="var(--red)"
          fillOpacity={d.n === 0 ? 0.06 : 0.14 + (d.n / max) * 0.72}
          {...bind(d.tip)}
        />
      ))}
    </svg>
  );
}

/* ── Profit per project, which can go below the line ───────────────── */
export function ProfitBars({
  rows,
  bind = noBind,
}: {
  rows: { label: string; value: number; running: boolean; tip: string }[];
  bind?: Bind;
}) {
  const W = 316;
  const H = 110;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value))) * 1.2;
  const anyNeg = rows.some((r) => r.value < 0);
  const zero = anyNeg ? H * 0.68 : H;
  const bw = Math.min(46, W / Math.max(rows.length, 1) - 18);
  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full block" style={{ overflow: "visible" }} role="img">
      <line x1={0} x2={W} y1={zero} y2={zero} stroke="var(--grid-ink)" strokeWidth={1} />
      {rows.map((r, i) => {
        const cx = (W / rows.length) * i + W / rows.length / 2;
        const h = (Math.abs(r.value) / max) * (r.value >= 0 ? zero : H - zero);
        const fill = r.running ? OTHER : r.value >= 0 ? SERIES[2] : SERIES[1];
        return (
          <g key={r.label + i}>
            {h > 0.5 && (
              <path
                d={r.value >= 0 ? barPath(cx - bw / 2, zero - h, bw, h) : barPath(cx - bw / 2, zero, bw, h, 0)}
                fill={fill}
              />
            )}
            <text className="r-vl" x={cx} y={r.value >= 0 ? zero - h - 6 : zero + h + 14} textAnchor="middle">
              {short(r.value)}
            </text>
            <text className="r-ax" x={cx} y={H + 16} textAnchor="middle">{r.label}</text>
            <rect x={cx - bw / 2 - 8} y={0} width={bw + 16} height={H} fill="transparent" {...bind(r.tip)} />
          </g>
        );
      })}
    </svg>
  );
}

/* ── Legend ────────────────────────────────────────────────────────── */
export function Legend({ items }: { items: { label: string; color: string; value?: string }[] }) {
  return (
    <div className="flex flex-wrap gap-y-1 gap-x-3.5 mt-3">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5 text-[12.5px] font-bold t-secondary">
          <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: i.color }} />
          {i.label}
          {i.value && <b className="num t-primary ml-0.5">{i.value}</b>}
        </span>
      ))}
    </div>
  );
}
