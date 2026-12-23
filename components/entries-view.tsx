"use client";

import { useState } from "react";
import Link from "next/link";
import { IconChevronLeft, IconChevronRight, IconList } from "@tabler/icons-react";
import { formatINR, todayInIndia } from "@/lib/format";
import TransactionRow, { type TxnRowDatum } from "@/components/transaction-row";
import { Empty } from "@/components/ui";

export type EntryListRow = TxnRowDatum & {
  /** Whose money it was. */
  by: string;
  /** Income or spending, as opposed to money that only moved. */
  pl: boolean;
  dir: "in" | "out" | "neutral";
};

type Kind = "all" | "spent" | "income" | "moved";

export default function EntriesView({
  rows,
  label,
  prev,
  next,
  meId,
  people,
}: {
  rows: EntryListRow[];
  label: string;
  prev: string;
  next: string | null;
  meId: string;
  people: { id: string; name: string }[];
}) {
  const [who, setWho] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (!who || r.by === who) &&
      (kind === "all" || (kind === "moved" ? !r.pl : r.pl && r.dir === (kind === "income" ? "in" : "out"))) &&
      (!q || `${r.note} ${r.categoryName ?? ""} ${r.subtitle ?? ""} ${r.amount}`.toLowerCase().includes(q)),
  );
  const total = (dir: "in" | "out") => shown.reduce((s, r) => (r.pl && r.dir === dir ? s + r.amount : s), 0);
  const days = [...new Set(shown.map((r) => r.date))];
  const today = todayInIndia();

  return (
    <div className="min-h-screen pb-28">
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <Link href={`/app/entries?month=${prev}`} className="icon-btn" aria-label="Month before">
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

      <div className="card mx-5 p-4 flex gap-4">
        <div className="flex-1">
          <div className="text-[13px] font-semibold t-secondary">Income</div>
          <div className="text-[20px] font-bold num mt-0.5 t-green">{formatINR(total("in"))}</div>
        </div>
        <div className="flex-1">
          <div className="text-[13px] font-semibold t-secondary">Spent</div>
          <div className="text-[20px] font-bold num mt-0.5">{formatINR(total("out"))}</div>
        </div>
      </div>

      <div className="px-5 mt-3">
        <input
          className="input"
          type="search"
          aria-label="Search this month"
          placeholder="Search this month"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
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
        days.map((d) => (
          <section key={d}>
            <div className="section-label">
              {d === today
                ? "Today"
                : new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}
            </div>
            <div className="px-5 flex flex-col gap-2">
              {shown
                .filter((r) => r.date === d)
                .map((r) => (
                  <TransactionRow key={r.id} t={r} />
                ))}
            </div>
          </section>
        ))
      )}
      <p className="px-5 pt-4 text-[13px] font-medium t-tertiary leading-relaxed">
        What others marked Personal shows here only if they chose to share it.
      </p>
    </div>
  );
}
