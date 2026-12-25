import Link from "next/link";
import { IconArrowLeft } from "@tabler/icons-react";
import { formatINR } from "@/lib/format";

/** The small shared pieces the screens are assembled from. */

export function ScreenHead({
  title,
  back,
  children,
}: {
  title: string;
  back: string;
  /** Buttons on the right. */
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
      <div className="flex items-center gap-3 min-w-0">
        <Link href={back} className="icon-btn" aria-label="Back">
          <IconArrowLeft size={18} stroke={1.8} />
        </Link>
        <h1 className="text-[19px] font-bold truncate">{title}</h1>
      </div>
      {children && <div className="flex gap-2 shrink-0">{children}</div>}
    </div>
  );
}

export function Meter({ value, max, over }: { value: number; max: number; over?: boolean }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="bar-track">
      <div
        className="bar-fill"
        style={{
          width: `${Math.min(100, value > 0 ? Math.max(3, pct) : 0)}%`,
          background: over ? "var(--red)" : "var(--text)",
        }}
      />
    </div>
  );
}

/** A label on the left, a figure on the right. */
export function Line({
  k,
  v,
  strong,
  tone,
}: {
  k: React.ReactNode;
  v: React.ReactNode;
  strong?: boolean;
  tone?: "red" | "green";
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-[5px]">
      <span className={`text-[14px] min-w-0 ${strong ? "font-bold" : "font-semibold t-secondary"}`}>{k}</span>
      <span
        className={`text-[14.5px] num shrink-0 ${strong ? "font-bold" : "font-semibold"} ${
          tone === "red" ? "t-red" : tone === "green" ? "t-green" : ""
        }`}
      >
        {v}
      </span>
    </div>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="card mx-5 p-6 text-center">
      {icon && <div className="flex justify-center mb-3 t-tertiary">{icon}</div>}
      <p className="text-[15px] font-bold mb-1">{title}</p>
      {children && (
        <p className="text-[14px] font-semibold t-secondary leading-relaxed">{children}</p>
      )}
    </div>
  );
}

/** A row of chips where exactly one is chosen. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T | null;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  hint?: string;
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            className={`chip ${value === o.id ? "active" : ""}`}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

export function Toggle({
  label,
  hint,
  on,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <div className="text-[15px] font-semibold">{label}</div>
        {hint && <div className="text-[13px] font-medium t-tertiary mt-0.5 leading-snug">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        className={`toggle ${on ? "on" : ""}`}
        onClick={() => onChange(!on)}
      >
        <span className="knob" />
      </button>
    </div>
  );
}

/** "+₹4,200" in green or "−₹800" in red. */
export function Signed({ amount }: { amount: number }) {
  return (
    <span className={amount < 0 ? "t-red" : amount > 0 ? "t-green" : ""}>
      {amount > 0 ? "+" : ""}
      {formatINR(amount)}
    </span>
  );
}

/** The month, drawn as a ring. Sits on a hero card, so its colours come from
 *  the hero's own tokens rather than the page's. */
export function Ring({
  pct,
  label,
  sub,
  size = 104,
  stroke = 11,
}: {
  pct: number;
  label: string;
  sub?: string;
  size?: number;
  stroke?: number;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const used = Math.min(100, Math.max(0, pct));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--on-hero-chip)"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - used / 100)}
          />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="text-[20px] font-extrabold num">{label}</span>
        {sub && <span className="text-[10.5px] font-semibold hero-soft mt-1">{sub}</span>}
      </div>
    </div>
  );
}

/** One of the three figures along the bottom of a hero card. */
export function HeroFigure({
  k,
  v,
  accent,
}: {
  k: string;
  v: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold hero-soft">{k}</div>
      <div className={`text-[15px] font-extrabold num mt-1 ${accent ? "hero-accent" : ""}`}>{v}</div>
    </div>
  );
}
