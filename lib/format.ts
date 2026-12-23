const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

/** The date in India at a given moment, as YYYY-MM-DD. The server's clock is UTC,
 *  which is still yesterday in India until 5:30 in the morning. */
export function dateInIndia(at: Date): string {
  return at.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** Today in India. The same on the phone and on the server, so a screen built
 *  on one never disagrees with the other. */
export function todayInIndia(): string {
  return dateInIndia(new Date());
}

export function formatINR(amount: number): string {
  if (!Number.isFinite(amount)) return "₹0";
  const abs = Math.abs(amount);
  const s = inr.format(abs);
  return amount < 0 ? `−${s}` : s;
}

export function formatINRExact(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function toINRInput(value: string): string {
  return value.replace(/[^\d.]/g, "");
}

/** Signed INR, e.g. "+₹17,700" / "−₹8,900" / "₹0". */
export function formatSigned(amount: number): string {
  if (amount < 0) return `−${formatINR(-amount)}`;
  if (amount > 0) return `+${formatINR(amount)}`;
  return formatINR(0);
}

export function parseINR(value: string): number {
  const n = parseFloat(toINRInput(value));
  return Number.isFinite(n) ? n : 0;
}

export function monthKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function formatMonthYear(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

export function formatDayMonth(date: string): string {
  return new Date(date).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

export function formatFullDate(date: string): string {
  if (date === todayInIndia()) return "Today";
  return new Date(date).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatTime(date: string): string {
  return new Date(date).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** "5 Dec 2026". */
export function formatDate(date: string): string {
  return new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** "2026-12" to its first day, last day and name. */
export function monthSpan(month: string): { from: string; to: string; label: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, "0")}`,
    label: new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
  };
}

/** The month before or after: shiftMonth("2026-12", 1) is "2027-01". */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** "1–31 Aug", or "12 Aug – 4 Sep 2026" when it spans months. */
export function periodLabel(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  const mon = (d: Date) => d.toLocaleDateString("en-IN", { month: "short" });
  if (start.slice(0, 7) === end.slice(0, 7)) return `${s.getDate()}–${e.getDate()} ${mon(e)} ${e.getFullYear()}`;
  const startYear = s.getFullYear() === e.getFullYear() ? "" : ` ${s.getFullYear()}`;
  return `${s.getDate()} ${mon(s)}${startYear} – ${e.getDate()} ${mon(e)} ${e.getFullYear()}`;
}
