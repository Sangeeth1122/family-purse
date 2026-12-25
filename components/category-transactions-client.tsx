"use client";

import { useMemo, useState } from "react";
import { formatDayMonth, formatINR, monthSpan, shiftMonth, todayInIndia } from "@/lib/format";
import type { Pot } from "@/lib/entry-row";
import TransactionRow, { type TxnRowDatum } from "@/components/transaction-row";

type Filter = "month" | "prev" | "all";

function dayLabel(date: string): string {
  const diff = Math.round((Date.parse(todayInIndia()) - Date.parse(date)) / 86400000);
  if (diff === 0) return `Today, ${formatDayMonth(date)}`;
  if (diff === 1) return `Yesterday, ${formatDayMonth(date)}`;
  return formatDayMonth(date);
}

export default function CategoryTransactionsClient({
  rows,
  budgetAmount,
}: {
  /** `pot` is null for income. */
  rows: (TxnRowDatum & { pot: Pot | null })[];
  /** This category's part of the monthly budget, which counts Family spends only. */
  budgetAmount: number | null;
}) {
  const [filter, setFilter] = useState<Filter>("month");
  const [searchQuery, setSearchQuery] = useState("");
  const month = todayInIndia().slice(0, 7);
  const cur = monthSpan(month);
  const prevBounds = monthSpan(shiftMonth(month, -1));

  const shown = useMemo(() => {
    let list = rows;
    if (filter === "month") list = rows.filter((r) => r.date >= cur.from && r.date <= cur.to);
    else if (filter === "prev") list = rows.filter((r) => r.date >= prevBounds.from && r.date <= prevBounds.to);

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (r) =>
          r.note?.toLowerCase().includes(q) ||
          r.categoryName?.toLowerCase().includes(q) ||
          r.creatorName?.toLowerCase().includes(q) ||
          String(r.amount).includes(q)
      );
    }
    return list;
  }, [filter, rows, cur.from, cur.to, prevBounds.from, prevBounds.to, searchQuery]);

  const spent = (pot: Pot) =>
    rows
      .filter((r) => r.pot === pot && r.date >= cur.from && r.date <= cur.to)
      .reduce((s, r) => s + r.amount, 0);
  const budgetSpent = spent("family");
  const personal = spent("personal");
  const other = spent("other");
  const left = budgetAmount != null ? budgetAmount - budgetSpent : null;
  const over = left != null && left < 0;

  const groups = useMemo(() => {
    const list: { label: string; items: TxnRowDatum[] }[] = [];
    for (const r of shown) {
      const label = dayLabel(r.date);
      const last = list[list.length - 1];
      if (last && last.label === label) last.items.push(r);
      else list.push({ label, items: [r] });
    }
    return list;
  }, [shown]);

  const filters: { key: Filter; label: string }[] = [
    { key: "month", label: "This month" },
    { key: "prev", label: "Last month" },
    { key: "all", label: "Both months" },
  ];

  return (
    <>
      <div className="card mx-5 mt-4 p-5 flex items-center justify-between">
        <div>
          <div className="text-[13.5px] font-semibold t-secondary uppercase" style={{ letterSpacing: "0.04em", marginBottom: 6 }}>
            Family spending this month
          </div>
          <div>
            <span className="text-[24px] font-bold num">{formatINR(budgetSpent)}</span>
          </div>
          {budgetAmount != null && (
            <div className="text-[13px] font-semibold t-tertiary mt-1">
              Of {formatINR(budgetAmount)} in the family budget
            </div>
          )}
          {personal > 0 && (
            <div className="text-[13.5px] font-semibold t-secondary mt-2">Personal: {formatINR(personal)}, kept apart</div>
          )}
          {other > 0 && (
            <div className="text-[13px] font-semibold t-tertiary mt-1">
              Projects, specific budgets, interest: {formatINR(other)}
            </div>
          )}
        </div>
        {left != null && (
          <div
            className="text-right text-[13.5px] font-semibold"
            style={{ color: over ? "var(--red)" : "var(--text-tertiary)" }}
          >
            <span
              className="block text-[17px] font-bold num"
              style={{ color: over ? "var(--red)" : "var(--text)" }}
            >
              {over ? formatINR(-left) : formatINR(left)}
            </span>
            {over ? "over" : "left"}
          </div>
        )}
      </div>

      <div className="px-5 pt-4 flex gap-2">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`chip ${filter === f.key ? "active" : ""}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="px-5 pt-3">
        <input
          type="text"
          className="input"
          placeholder="Search note, category, or amount…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div className="px-5 mt-1 pb-4">
        {groups.length === 0 && (
          <div className="card p-6 text-center">
            <p className="text-[15px] font-bold mb-1">Nothing here yet</p>
            <p className="text-[14px] font-semibold t-secondary">
              Transactions in this category will show up here.
            </p>
          </div>
        )}
        {groups.map((g) => (
          <div key={g.label}>
            <div
              className="text-[12.5px] font-bold uppercase t-tertiary pb-2 pt-4"
              style={{ letterSpacing: "0.05em" }}
            >
              {g.label}
            </div>
            <div className="flex flex-col gap-2">
              {g.items.map((r) => (
                <TransactionRow key={r.id} t={r} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
