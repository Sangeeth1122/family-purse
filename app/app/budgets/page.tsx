import Link from "next/link";
import { IconPlus, IconWallet } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { budgetKind, budgetResult } from "@/lib/budget-result";
import { formatINR, periodLabel } from "@/lib/format";
import { failed } from "@/lib/log-supabase-error";
import type { BudgetListItem } from "@/lib/types";
import { Empty, Meter, ScreenHead } from "@/components/ui";

export default async function BudgetsPage() {
  const supabase = await createClient();
  const res = await supabase.rpc("fp_list_budgets", { p_active_only: false });
  if (res.error) throw failed("budgets", "Could not load budgets.", res);
  const budgets = (res.data ?? []) as BudgetListItem[];
  const open = budgets.filter((b) => !b.closed_at && b.active);
  const groups: [string, BudgetListItem[]][] = [
    ["Over, ready to close", open.filter((b) => b.ended)],
    ["Running", open.filter((b) => !b.ended)],
    ["Closed", budgets.filter((b) => b.closed_at)],
    ["Inactive", budgets.filter((b) => !b.closed_at && !b.active)],
  ];

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Budgets" back="/app/dashboard">
        <Link href="/app/budgets/new" className="icon-btn" aria-label="Add budget">
          <IconPlus size={18} />
        </Link>
      </ScreenHead>
      {budgets.length === 0 && (
        <Empty icon={<IconWallet size={22} />} title="No budgets yet">
          Set one for the month, or for something specific like a trip.
        </Empty>
      )}
      {groups.map(
        ([title, bs]) =>
          bs.length > 0 && (
            <section key={title}>
              <div className="section-label">{title}</div>
              <div className="px-5 flex flex-col gap-2.5">
                {bs.map((b) => (
                  <BudgetCard key={b.id} b={b} />
                ))}
              </div>
            </section>
          ),
      )}
    </div>
  );
}

function BudgetCard({ b }: { b: BudgetListItem }) {
  // A closed budget keeps the result it was closed with.
  const spent = b.closed_spent ?? b.total_spent;
  const left = b.total_amount - spent;
  const result = budgetResult(spent, b.total_amount);
  return (
    <Link href={`/app/budgets/${b.id}`} className="budget-card">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-[16.5px] font-bold truncate">{b.name}</div>
          <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">
            {[budgetKind(b), b.specific && !b.shared ? "only you" : null, periodLabel(b.start_date, b.end_date)]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
        {b.closed_at && <span className={`badge ${result.good ? "green" : "inactive"}`}>{result.label}</span>}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className={`text-[22px] font-bold num ${left < 0 ? "t-red" : ""}`}>{formatINR(spent)}</span>
        <span className="text-[14.5px] font-semibold t-tertiary num">of {formatINR(b.total_amount)}</span>
      </div>
      <Meter value={spent} max={b.total_amount} over={left < 0} />
      <div className={`text-[12.5px] font-semibold ${left < 0 ? "t-red" : "t-tertiary"}`}>
        {left < 0 ? `Over by ${formatINR(-left)}` : `${formatINR(left)} left`}
      </div>
    </Link>
  );
}
