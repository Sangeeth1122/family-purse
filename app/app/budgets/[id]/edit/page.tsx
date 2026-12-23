import { redirect } from "next/navigation";
import BudgetForm from "@/components/budget-form";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { BudgetDetail } from "@/lib/types";

export default async function EditBudgetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, detailRes, catsRes, projectsRes] = await Promise.all([
    getMe(),
    supabase.rpc("fp_get_budget_detail", { p_budget_id: id }),
    supabase.from("categories").select("id, name, color, active").eq("system", false).order("sort_order"),
    supabase.from("projects").select("id, name, created_at"),
  ]);
  const detail = detailRes.data as BudgetDetail | null;
  if (!detail?.budget.can_edit || detail.budget.closed_at) redirect("/app/budgets");
  // A switched-off category stays in the list while this budget still uses it.
  const used = new Set(detail.allocations.map((a) => a.category_id));
  return (
    <BudgetForm
      budget={{ ...detail, budget: { ...detail.budget, mine: detail.budget.created_by === me.id } }}
      familyBudgets
      categories={(catsRes.data ?? []).filter((c) => c.active || used.has(c.id))}
      projects={projectsRes.data ?? []}
    />
  );
}
