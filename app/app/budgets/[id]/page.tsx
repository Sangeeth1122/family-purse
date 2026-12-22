import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { BudgetDetail, Category, Transaction } from "@/lib/types";
import BudgetDetailView, { type UnallocatedRow } from "@/components/budget-detail-view";

/** Wrapped so the clock read stays out of the component body. */
function currentTimeMs(d = new Date()): number {
  return d.getTime();
}

export default async function BudgetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { id } = await params;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [meRes, detailRes, catsRes] = await Promise.all([
    supabase.from("users").select("*").eq("id", user.id).maybeSingle(),
    supabase.rpc("fp_get_budget_detail", { p_budget_id: id }),
    supabase.from("categories").select("*").order("sort_order"),
  ]);

  const me = meRes.data as { role: string } | null;
  if (meRes.error || detailRes.error) redirect("/app/budgets");

  const detail = detailRes.data as BudgetDetail | null;
  if (!detail) redirect("/app/budgets");

  const { budget, allocations, total_spent } = detail;
  const categories = (catsRes.data ?? []) as Category[];

  // Spend inside the budget's period that has no allocation behind it — mockup 30's
  // "Spent outside an allocation" group. The scope mirrors fp_get_budget_detail:
  // a monthly budget counts personal spend, a project budget counts that project's.
  const txnsRes = await supabase
    .from("transactions")
    .select("*")
    .eq("kind", "pl")
    .gte("date", budget.start_date)
    .lte("date", budget.end_date);
  const txns = (txnsRes.data ?? []) as Transaction[];
  const allocatedIds = new Set(allocations.map((a) => a.category_id));

  const unallocatedSpend = new Map<string, number>();
  for (const t of txns) {
    if (t.type !== "expense" && t.type !== "interest_expense") continue;
    const inScope =
      budget.type === "monthly"
        ? t.scope_type === "personal"
        : t.scope_type === "project" && t.scope_id === budget.project_id;
    if (!inScope) continue;
    const key = t.category_id ?? "uncategorised";
    if (t.category_id && allocatedIds.has(t.category_id)) continue;
    unallocatedSpend.set(key, (unallocatedSpend.get(key) ?? 0) + t.amount);
  }

  const unallocatedRows: UnallocatedRow[] = [...unallocatedSpend.entries()]
    .map(([categoryId, amount]) => {
      const cat = categories.find((c) => c.id === categoryId);
      return {
        categoryId,
        name: cat?.name ?? "Uncategorised",
        color: cat?.color ?? "#8A867C",
        amount,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  // Rollover fund calculation from previous month
  let rolloverAmount = 0;
  if (budget.type === "monthly") {
    const { data: prevBudget } = await supabase
      .from("budgets")
      .select("id, total_amount, start_date, end_date")
      .eq("type", "monthly")
      .eq("active", true)
      .lt("start_date", budget.start_date)
      .order("start_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (prevBudget) {
      const { data: prevSpentData } = await supabase
        .from("transactions")
        .select("amount")
        .eq("kind", "pl")
        .in("type", ["expense", "interest_expense"])
        .gte("date", prevBudget.start_date)
        .lte("date", prevBudget.end_date);
      const prevSpent = (prevSpentData ?? []).reduce((s: number, t: { amount: number }) => s + t.amount, 0);
      rolloverAmount = Math.max(0, Math.round(prevBudget.total_amount - prevSpent));
    }
  }

  return (
    <BudgetDetailView
      detail={detail}
      totalSpent={total_spent}
      unallocatedRows={unallocatedRows}
      isAdmin={me?.role === "admin"}
      nowMs={currentTimeMs()}
      rolloverAmount={rolloverAmount}
    />
  );
}
