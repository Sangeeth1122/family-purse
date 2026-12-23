import BudgetForm from "@/components/budget-form";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export default async function NewBudgetPage() {
  const supabase = await createClient();
  const [me, catsRes, projectsRes] = await Promise.all([
    getMe(),
    supabase.from("categories").select("id, name, color").eq("system", false).eq("active", true).order("sort_order"),
    supabase.from("projects").select("id, name, created_at").eq("status", "active"),
  ]);
  return (
    <BudgetForm
      familyBudgets={me.role === "admin" || me.can_manage_budgets}
      categories={catsRes.data ?? []}
      projects={projectsRes.data ?? []}
    />
  );
}
