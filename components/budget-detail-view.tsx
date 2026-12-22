"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IconArrowLeft,
  IconDots,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
} from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatINR } from "@/lib/format";
import type { BudgetDetail } from "@/lib/types";
import AddBudgetSheet from "@/components/add-budget-sheet";

export type UnallocatedRow = {
  categoryId: string;
  name: string;
  color: string;
  amount: number;
};

/** "1–31 Aug 2026", or "12 Aug – 4 Sep 2026" when the budget spans months. */
function periodLabel(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  const mon = (d: Date) => d.toLocaleDateString("en-IN", { month: "short" });
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    return `${s.getDate()}–${e.getDate()} ${mon(e)} ${e.getFullYear()}`;
  }
  return `${s.getDate()} ${mon(s)} – ${e.getDate()} ${mon(e)} ${e.getFullYear()}`;
}

/** 1 → "1st", 2 → "2nd", 11 → "11th". */
function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  const rem10 = n % 10;
  return `${n}${rem10 === 1 ? "st" : rem10 === 2 ? "nd" : rem10 === 3 ? "rd" : "th"}`;
}

export default function BudgetDetailView({
  detail,
  totalSpent,
  unallocatedRows,
  isAdmin,
  nowMs,
  rolloverAmount,
}: {
  detail: BudgetDetail;
  totalSpent: number;
  unallocatedRows: UnallocatedRow[];
  isAdmin: boolean;
  /** Server-rendered "now", so the pace numbers match between server and client. */
  nowMs: number;
  /** Unspent amount carried over from the previous monthly budget, 0 when none. */
  rolloverAmount: number;
}) {
  const router = useRouter();
  const { budget, allocations } = detail;
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pct = budget.total_amount > 0 ? (totalSpent / budget.total_amount) * 100 : 0;
  const over = totalSpent > budget.total_amount;
  const allocatedTotal = allocations.reduce((s, a) => s + a.amount, 0);
  const unallocated = budget.total_amount - allocatedTotal;
  const unallocatedSpent = unallocatedRows.reduce((s, r) => s + r.amount, 0);
  const unallocatedPct = unallocated > 0 ? Math.round((unallocatedSpent / unallocated) * 100) : null;

  // Day N of M inside the budget's own period, and the day the total is reached
  // at the current pace (mockup 30's two summary notes).
  const startMs = new Date(budget.start_date).getTime();
  const endMs = new Date(budget.end_date).getTime();
  const totalDays = Math.round((endMs - startMs) / 86400000) + 1;
  const elapsedRaw = Math.round((nowMs - startMs) / 86400000) + 1;
  const elapsedDay = Math.min(totalDays, Math.max(1, elapsedRaw));
  const hitDay =
    totalSpent > 0 && totalSpent < budget.total_amount
      ? Math.ceil((elapsedDay * budget.total_amount) / totalSpent)
      : null;
  const hitDayOfMonth =
    hitDay != null && hitDay <= totalDays
      ? new Date(startMs + (hitDay - 1) * 86400000).getDate()
      : null;

  async function setActive(active: boolean) {
    setError(null);
    setBusy(true);
    const { error: err } = await createClient().rpc("fp_set_budget_active", {
      p_budget_id: budget.id,
      p_active: active,
    });
    setBusy(false);
    setMenuOpen(false);
    if (err) {
      setError(err.message);
      return;
    }
    router.refresh();
  }

  return (
    <div className="min-h-screen pb-24">
      {/* ---------- Top bar ---------- */}
      <div className="flex items-center justify-between px-5 pt-5 pb-2">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/app/budgets" className="icon-btn shrink-0" aria-label="Back">
            <IconArrowLeft size={18} stroke={1.8} />
          </Link>
          <h1 className="text-[19px] font-bold truncate" style={{ letterSpacing: "-0.01em" }}>
            {budget.name}
          </h1>
        </div>
        {isAdmin && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Budget options"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <IconDots size={20} />
          </button>
        )}
      </div>

      <div className="px-5 pb-0.5 text-[12px] font-semibold t-tertiary">
        {budget.type === "monthly" ? "Monthly" : "Project"} ·{" "}
        {periodLabel(budget.start_date, budget.end_date)} · {budget.active ? "Active" : "Inactive"}
      </div>

      {menuOpen && isAdmin && (
        <div
          className="card mx-5 mt-1.5 overflow-hidden"
          style={{ boxShadow: "var(--shadow-modal)" }}
        >
          <button
            type="button"
            className="flex items-center gap-2.5 w-full px-4 py-3.5 text-[14px] font-semibold text-left border-b"
            style={{ borderColor: "var(--border)" }}
            onClick={() => {
              setMenuOpen(false);
              setEditing(true);
            }}
          >
            <IconPencil size={16} stroke={1.8} /> Edit budget
          </button>
          <button
            type="button"
            className="flex items-center gap-2.5 w-full px-4 py-3.5 text-[14px] font-semibold text-left"
            disabled={busy}
            onClick={() => setActive(!budget.active)}
          >
            {budget.active ? (
              <>
                <IconPlayerPause size={16} stroke={1.8} /> Mark inactive
              </>
            ) : (
              <>
                <IconPlayerPlay size={16} stroke={1.8} /> Mark active
              </>
            )}
          </button>
        </div>
      )}

      {error && <p className="px-5 mt-2 text-[12.5px] font-semibold t-red">{error}</p>}

      {/* ---------- Summary ---------- */}
      <div className="card mx-5 mt-3 px-5 py-[18px]">
        <div
          className="text-[12px] font-semibold t-secondary uppercase mb-[7px]"
          style={{ letterSpacing: "0.04em" }}
        >
          Spent this period
        </div>
        <div className="flex items-baseline gap-[7px] mb-3">
          <span className={`text-[26px] font-semibold num ${over ? "t-red" : ""}`}>
            {formatINR(totalSpent)}
          </span>
          <span className="text-[14px] font-semibold t-tertiary num">
            of {formatINR(budget.total_amount)}
          </span>
        </div>
        {rolloverAmount > 0 && (
          <div className="text-[11.5px] font-semibold t-tertiary mb-2.5">
            Plus {formatINR(rolloverAmount)} rolled over from last month
          </div>
        )}
        <div className="bar-track">
          <div
            className="bar-fill"
            style={{
              width: `${Math.min(100, Math.max(3, pct))}%`,
              background: over ? "var(--red)" : "var(--text)",
            }}
          />
        </div>
        <div className="flex justify-between gap-2.5 mt-2.5 text-[11.5px] font-semibold t-tertiary">
          <span className={over ? "t-red" : ""}>
            {Math.round(pct)}% used · day {elapsedDay} of {totalDays}
          </span>
          <span>
            {over
              ? `Over by ${formatINR(totalSpent - budget.total_amount)}`
              : hitDayOfMonth != null
                ? `At this pace, ${formatINR(budget.total_amount)} is reached on the ${ordinal(hitDayOfMonth)}`
                : `${formatINR(budget.total_amount - totalSpent)} left`}
          </span>
        </div>
      </div>

      {/* ---------- Allocated / unallocated ---------- */}
      <div className="mx-5 mt-2.5 flex gap-2.5">
        <div className="card flex-1 px-3.5 py-3">
          <div
            className="text-[11px] font-semibold t-tertiary uppercase"
            style={{ letterSpacing: "0.04em" }}
          >
            Allocated
          </div>
          <div className="text-[17px] font-bold num mt-[5px]">{formatINR(allocatedTotal)}</div>
        </div>
        <div className="card flex-1 px-3.5 py-3">
          <div
            className="text-[11px] font-semibold t-tertiary uppercase"
            style={{ letterSpacing: "0.04em" }}
          >
            Unallocated
          </div>
          <div className="text-[17px] font-bold num mt-[5px]">{formatINR(unallocated)}</div>
        </div>
      </div>

      {/* ---------- Category allocations ---------- */}
      <div className="section-label">
        Category allocations
        {isAdmin && (
          <button type="button" className="action" onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
      </div>

      {allocations.length === 0 ? (
        <div className="card mx-5 p-6 text-center">
          <p className="text-[13.5px] font-bold mb-1">No category allocations</p>
          <p className="text-[12.5px] font-semibold t-secondary leading-relaxed">
            Every rupee of this budget is unallocated — all spend in the period counts
            against the total.
          </p>
        </div>
      ) : (
        <div className="px-5 flex flex-col gap-2.5">
          {allocations.map((a) => {
            const aPct = a.amount > 0 ? (a.spent / a.amount) * 100 : 0;
            const aOver = a.spent > a.amount;
            return (
              <Link key={a.id} href={`/app/categories/${a.category_id}`} className="card p-4 block">
                <div className="flex items-center justify-between gap-2.5">
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="dot" style={{ background: a.category_color }} />
                    <span className="text-[15px] font-semibold truncate">{a.category_name}</span>
                  </span>
                  <span className="text-[14px] num whitespace-nowrap">
                    <span className={`font-bold ${aOver ? "t-red" : ""}`}>{formatINR(a.spent)}</span>
                    <span className="font-semibold t-tertiary"> / {formatINR(a.amount)}</span>
                  </span>
                </div>
                <div className="bar-track mt-2.5">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${Math.min(100, Math.max(3, aPct))}%`,
                      background: aOver ? "var(--red)" : "var(--text)",
                    }}
                  />
                </div>
                <div className="flex justify-between mt-2.5 text-[11px] font-semibold t-tertiary">
                  <span>{Math.round(aPct)}% of allocation</span>
                  <span className={aOver ? "t-red" : ""}>
                    {aOver
                      ? `${formatINR(a.spent - a.amount)} over`
                      : `${formatINR(a.amount - a.spent)} left`}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* ---------- Spend with no allocation behind it ---------- */}
      {unallocatedRows.length > 0 && (
        <>
          <div className="section-label">Spent outside an allocation</div>
          <div
            className="mx-5 px-4 py-3.5 rounded-xl"
            style={{ background: "var(--card)", border: "1px dashed rgba(0,0,0,0.15)" }}
          >
            <div className="flex items-center justify-between gap-2.5 mb-2">
              <span className="text-[14px] font-semibold num">
                {formatINR(unallocatedSpent)} of {formatINR(Math.max(0, unallocated))} unallocated
              </span>
              {unallocatedPct !== null && (
                <span className="text-[11.5px] font-semibold t-tertiary">{unallocatedPct}% used</span>
              )}
            </div>
            {unallocatedRows.map((r) => (
              <div
                key={r.categoryId}
                className="flex items-center justify-between py-1 text-[12.5px] font-semibold t-secondary"
              >
                <span className="flex items-center">
                  <span className="dot mr-2" style={{ background: r.color }} />
                  {r.name}
                </span>
                <span className="num">{formatINR(r.amount)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <p className="px-5 pt-3.5 text-[11.5px] font-medium t-tertiary leading-relaxed">
        Giving a category an allocation moves it out of this group. Unallocated headroom is
        the budget total minus everything allocated, so it can run out on its own.
      </p>

      {editing && (
        <AddBudgetSheet
          open
          budget={{
            budget: {
              id: budget.id,
              name: budget.name,
              type: budget.type,
              total_amount: budget.total_amount,
              start_date: budget.start_date,
              end_date: budget.end_date,
              project_id: budget.project_id,
              active: budget.active,
            },
            allocations: allocations.map((a) => ({
              id: a.id,
              category_id: a.category_id,
              amount: a.amount,
            })),
          }}
          onClose={() => setEditing(false)}
          onDeleted={() => {
            setEditing(false);
            router.push("/app/budgets");
          }}
        />
      )}
    </div>
  );
}
