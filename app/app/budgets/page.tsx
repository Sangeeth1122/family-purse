import Link from "next/link";
import { redirect } from "next/navigation";
import { IconWallet, IconCalendar, IconFolderOpen } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/format";
import { failed } from "@/lib/log-supabase-error";
import type { BudgetListItem } from "@/lib/types";
import { AddBudgetButton, AddBudgetRow } from "@/components/add-budget-sheet";

/** "1–31 Aug" for a budget inside one month, "12 Aug – 4 Sep 2026" when it spans months. */
function periodLabel(start: string, end: string): string {
  const s = new Date(start);
  const e = new Date(end);
  const sameMonth = s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth();
  const thisYear = e.getFullYear() === new Date().getFullYear();
  const mon = (d: Date) => d.toLocaleDateString("en-IN", { month: "short" });
  const year = thisYear ? "" : ` ${e.getFullYear()}`;
  if (sameMonth) return `${s.getDate()}–${e.getDate()} ${mon(e)}${year}`;
  return `${s.getDate()} ${mon(s)} – ${e.getDate()} ${mon(e)}${year}`;
}

function BudgetCard({ b }: { b: BudgetListItem }) {
  const pct = b.total_amount > 0 ? (b.total_spent / b.total_amount) * 100 : 0;
  const over = pct > 100;
  const unallocated = b.total_amount - (b.total_allocated ?? 0);

  return (
    <Link key={b.id} href={`/app/budgets/${b.id}`} className="budget-card">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-[15.5px] font-bold truncate">{b.name}</div>
          <div className="flex items-center gap-1.5 mt-1 text-[11.5px] font-semibold t-tertiary">
            {b.type === "monthly" ? (
              <IconCalendar size={14} stroke={1.8} />
            ) : (
              <IconFolderOpen size={14} stroke={1.8} />
            )}
            <span>{b.type === "monthly" ? "Monthly" : "Project"}</span>
            <span>· {periodLabel(b.start_date, b.end_date)}</span>
          </div>
        </div>
        <span className={`badge ${b.active ? "green" : "inactive"}`}>
          {b.active ? "Active" : "Inactive"}
        </span>
      </div>

      <div className="flex items-baseline gap-1.5">
        <span className={`text-[22px] font-bold num ${over ? "t-red" : ""}`}>
          {formatINR(b.total_spent)}
        </span>
        <span className="text-[13px] font-semibold t-tertiary num">
          of {formatINR(b.total_amount)}
        </span>
      </div>

      <div className="bar-track">
        <div
          className="bar-fill"
          style={{
            width: `${Math.min(100, Math.max(3, pct))}%`,
            background: over ? "var(--red)" : b.active ? "var(--text)" : "var(--text-tertiary)",
          }}
        />
      </div>

      <div className="flex justify-between gap-2.5 text-[11px] font-semibold t-tertiary">
        <span className={over ? "t-red" : ""}>
          {over ? `Over by ${formatINR(b.total_spent - b.total_amount)}` : `${Math.round(pct)}% used`}
        </span>
        <span>
          {b.total_allocated > 0
            ? `${formatINR(b.total_allocated)} allocated · ${formatINR(unallocated)} unallocated`
            : "No category allocations"}
        </span>
      </div>
    </Link>
  );
}

export default async function BudgetsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [meRes, budgetsRes] = await Promise.all([
    supabase.from("users").select("*").eq("id", user.id).maybeSingle(),
    supabase.rpc("fp_list_budgets", { p_active_only: false }),
  ]);

  const me = meRes.data as { role: string; family_id: string | null } | null;
  if (meRes.error || budgetsRes.error) {
    throw failed("budgets", "Could not load budgets.", meRes, budgetsRes);
  }

  const budgets = (budgetsRes.data ?? []) as BudgetListItem[];
  const active = budgets.filter((b) => b.active);
  const inactive = budgets.filter((b) => !b.active);
  const isAdmin = me?.role === "admin";

  return (
    <div className="min-h-screen pb-24">
      <div className="flex items-center justify-between px-5 pt-5 pb-2">
        <h1 className="text-[20px] font-bold" style={{ letterSpacing: "-0.01em" }}>
          Budgets
        </h1>
        {isAdmin && <AddBudgetButton />}
      </div>

      {budgets.length > 0 && (
        <div className="px-5 pb-1 text-[12px] font-semibold t-tertiary">
          {active.length} active{inactive.length > 0 && ` · ${inactive.length} inactive`}
        </div>
      )}

      {budgets.length === 0 ? (
        <div className="card mx-5 mt-4 p-6 text-center">
          <IconWallet size={22} className="mx-auto mb-3 t-tertiary" />
          <p className="text-[13.5px] font-bold mb-1">No budgets yet</p>
          <p className="text-[12.5px] font-semibold t-secondary leading-relaxed mx-auto max-w-[280px]">
            Create a monthly or project budget to start tracking your spending.
          </p>
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <>
              <div className="section-label">Active</div>
              <div className="px-5 flex flex-col gap-2.5">
                {active.map((b) => (
                  <BudgetCard key={b.id} b={b} />
                ))}
              </div>
            </>
          )}

          {inactive.length > 0 && (
            <>
              <div className="section-label">Inactive</div>
              <div className="px-5 flex flex-col gap-2.5">
                {inactive.map((b) => (
                  <BudgetCard key={b.id} b={b} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {isAdmin && (
        <div className="px-5 mt-4">
          <AddBudgetRow />
        </div>
      )}

      <p className="px-5 pt-3.5 text-[11.5px] font-medium t-tertiary leading-relaxed">
        Only admins can create or edit a budget. Everyone in the family sees the same figures,
        because spend is read from the shared transaction list.
      </p>
    </div>
  );
}
