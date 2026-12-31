import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import type { Category, IncomeSource } from "@/lib/types";
import { todayInIndia } from "@/lib/format";
import { getMe } from "@/lib/session";
import CategoryManagerView from "@/components/category-manager-view";

type Allocation = { id: string; category_id: string; amount: number };

export default async function FamilyCategoriesPage() {
  const me = await getMe();
  const isAdmin = me.role === "admin";
  if (!isAdmin && !me.can_manage_budgets) redirect("/app/profile");

  const today = todayInIndia();
  const supabase = await createClient();
  const [catsRes, budgetRes, usageRes, sourcesRes] = await Promise.all([
    supabase.from("categories").select("*").eq("system", false).order("sort_order"),
    // This month's budget only. An allocation typed here must never land in a
    // month that is already over.
    supabase
      .from("budgets")
      .select("id, budget_category_allocations(id, category_id, amount)")
      .eq("type", "monthly")
      .eq("active", true)
      .is("closed_at", null)
      .lte("start_date", today)
      .gte("end_date", today)
      .limit(1)
      .maybeSingle(),
    supabase.rpc("fp_category_usage"),
    supabase.rpc("fp_my_income_sources"),
  ]);
  if (catsRes.error || budgetRes.error || usageRes.error || sourcesRes.error)
    throw failed("family/categories", "Could not load categories.", catsRes, budgetRes, usageRes, sourcesRes);

  const budget = budgetRes.data as { id: string; budget_category_allocations: Allocation[] } | null;
  const allocations = budget?.budget_category_allocations ?? [];

  return (
    <CategoryManagerView
      categories={(catsRes.data ?? []) as Category[]}
      myBudget={Object.fromEntries(allocations.map((a) => [a.category_id, a.amount]))}
      allocationIds={Object.fromEntries(allocations.map((a) => [a.category_id, a.id]))}
      tagged={(usageRes.data ?? {}) as Record<string, number>}
      monthlyBudgetId={budget?.id ?? null}
      familyId={me.family_id!}
      isAdmin={isAdmin}
      meId={me.id}
      sources={(sourcesRes.data ?? []) as IncomeSource[]}
    />
  );
}
