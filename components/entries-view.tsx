"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { IconChevronLeft, IconChevronRight, IconList } from "@tabler/icons-react";
import { formatINR, todayInIndia } from "@/lib/format";
import TransactionRow, { type TxnRowDatum } from "@/components/transaction-row";
import { Empty, Line } from "@/components/ui";
import type { Pot } from "@/lib/entry-row";

export type EntryListRow = TxnRowDatum & {
  /** Whose money it was. */
  by: string;
  /** Income or spending, as opposed to money that only moved. */
  pl: boolean;
  dir: "in" | "out" | "neutral";
  pot: Pot;
  /** What an "other" spend belongs to: Project, Budget or Interest. */
  tag: string;
};

type Kind = "all" | "spent" | "income" | "moved";

const PERSON = ["var(--p1)", "var(--p2)", "#7a5af8", "#b5612f", "#0f766e"];

/** Which pot an entry came out of, in the words used everywhere else. */
function potLabel(r: EntryListRow): string {
  if (!r.pl) return "Moved";
  if (r.dir === "in") return "Income";
  return { family: "Family", personal: "Just mine", other: r.tag }[r.pot] ?? "";
}

export default function EntriesView({
  rows,
  label,
  prev,
  next,
  meId,
  people,
  everything,
  initialQuery = "",
}: {
  rows: EntryListRow[];
  label: string;
  prev: string;
  next: string | null;
  meId: string;
  people: { id: string; name: string }[];
  /** True when every month is loaded, for a search across all of them. */
  everything?: boolean;
  initialQuery?: string;
}) {
  const [who, setWho] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState(initialQuery);
  const router = useRouter();

  const q = query.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (!who || r.by === who) &&
      (kind === "all" || (kind === "moved" ? !r.pl : r.pl && r.dir === (kind === "income" ? "in" : "out"))) &&
      (!q || `${r.note} ${r.categoryName ?? ""} ${r.subtitle ?? ""} ${r.amount}`.toLowerCase().includes(q)),
  );
  const income = shown.reduce((s, r) => (r.pl && r.dir === "in" ? s + r.amount : s), 0);
  const spent = (pot: Pot) => shown.reduce((s, r) => (r.pl && r.dir === "out" && r.pot === pot ? s + r.amount : s), 0);
  const other = spent("other");
  const days = [...new Set(shown.map((r) => r.date))];
  const today = todayInIndia();
  // You keep the first colour, so a list reads the same on every screen.
  const order = [meId, ...people.map((p) => p.id).filter((id) => id !== meId)];
  const colourOf = (id: string) => PERSON[Math.max(0, order.indexOf(id)) % PERSON.length];

  return (
    <div className="min-h-screen pb-28">
      <div className="flex items-center justify-between px-4 pt-5 pb-3">
        <Link
          href={everything ? "/app/entries" : `/app/entries?month=${prev}`}
          className="icon-btn"
          aria-label={everything ? "Back to this month" : "Month before"}
        >
          <IconChevronLeft size={18} />
        </Link>
        <h1 className="text-center">
          <span className="block text-[12.5px] font-semibold t-tertiary">Entries</span>
          <span className="block text-[18px] font-bold">{label}</span>
        </h1>
        {next ? (
          <Link href={`/app/entries?month=${next}`} className="icon-btn" aria-label="Next month">
            <IconChevronRight size={18} />
          </Link>
        ) : (
          <span className="icon-btn" style={{ opacity: 0.3 }} aria-hidden="true">
            <IconChevronRight size={18} />
          </span>
        )}
      </div>

      <div className="card mx-4 p-4">
        <Line k="Income" v={formatINR(income)} tone={income > 0 ? "green" : undefined} />
        <Line k="Family spending" v={formatINR(spent("family"))} strong />
        <Line k="Personal spending" v={formatINR(spent("personal"))} strong />
        {other > 0 && <Line k="Projects, specific budgets, interest" v={formatINR(other)} />}
      </div>

      <div className="px-4 mt-3">
        <input
          className="input"
          type="search"
          aria-label={everything ? "Search all months" : "Search this month"}
          placeholder={everything ? "Search all months" : "Search this month"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!everything && (
          <button
            type="button"
            className="chip mt-2.5"
            onClick={() => router.push(`/app/entries?all=1&q=${encodeURIComponent(query.trim())}`)}
          >
            Search all months
          </button>
        )}
        <div className="flex flex-wrap gap-2 mt-2.5">
          {people.length > 1 && (
            <select
              className="chip"
              aria-label="Whose entries"
              value={who}
              onChange={(e) => setWho(e.target.value)}
            >
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === meId ? "Me" : p.name}
                </option>
              ))}
            </select>
          )}
          {(["all", "spent", "income", "moved"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              className={`chip ${kind === k ? "active" : ""}`}
              onClick={() => setKind(k)}
            >
              {{ all: "All", spent: "Spent", income: "Income", moved: "Moved" }[k]}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="mt-4">
          <Empty icon={<IconList size={22} />} title={rows.length === 0 ? "No entries this month" : "Nothing matches"} />
        </div>
      ) : (
        days.map((d) => {
          const ofDay = shown.filter((r) => r.date === d);
          // Family and your own are never added together.
          const out = (pot: Pot) =>
            ofDay.reduce((s, r) => (r.pl && r.dir === "out" && r.pot === pot ? s + r.amount : s), 0);
          const totals = (
            [["Family", out("family")], ["Personal", out("personal")], ["Other", out("other")]] as const
          ).filter(([, v]) => v > 0);
          return (
            <section key={d}>
              <div className="section-label">
                <span>
                  {d === today
                    ? "Today"
                    : new Date(d).toLocaleDateString("en-IN", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        ...(everything && { year: "numeric" }),
                      })}
                </span>
                {totals.length > 0 && (
                  <span className="num t-secondary normal-case">
                    {totals.map(([k, v]) => `${k} ${formatINR(v)}`).join(" · ")}
                  </span>
                )}
              </div>
              <div className="mx-4 rows">
                {ofDay.map((r) => (
                  <TransactionRow
                    key={r.id}
                    t={r}
                    flat
                    badge={potLabel(r)}
                    personColor={colourOf(r.by)}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}
      <p className="px-4 pt-4 text-[13px] font-medium t-tertiary leading-relaxed">
        What others marked Personal shows here only if they chose to share it.
      </p>
    </div>
  );
}
