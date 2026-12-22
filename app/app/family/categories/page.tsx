import { redirect } from "next/navigation";
import { IconLock } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import type { Category, Transaction, UserRow } from "@/lib/types";
import CategoryManagerView from "@/components/category-manager-view";

export default async function FamilyCategoriesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: me }, catsRes, budgetsRes, txnsRes] = await Promise.all([
    supabase.from("users").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("categories").select("*").order("sort_order"),
    supabase
      .from("budgets")
      .select("id, type, start_date, end_date, active, budget_category_allocations(id, category_id, amount)")
      .eq("type", "monthly")
      .eq("active", true),
    supabase.from("transactions").select("*").eq("kind", "pl"),
  ]);

  const meRow = (me ?? null) as UserRow | null;
  if (catsRes.error || budgetsRes.error || txnsRes.error)
    throw failed("family/categories", "Could not load categories.", catsRes, budgetsRes, txnsRes);
  if (!meRow?.family_id) redirect("/setup");

  if (meRow.role !== "admin") {
    return (
      <div className="min-h-screen pb-24 px-5 pt-24 text-center">
        <div className="w-11 h-11 rounded-full bg-[rgba(0,0,0,0.06)] flex items-center justify-center mx-auto mb-3">
          <IconLock size={18} className="t-secondary" />
        </div>
        <h1 className="text-[17px] font-bold mb-1">Admins only</h1>
        <p className="text-[12.5px] font-semibold t-secondary leading-relaxed mx-auto max-w-[280px]">
          Category management — reordering, renaming, budgets and deletion — is
          kept with family admins. Ask an admin if this needs to change.
        </p>
      </div>
    );
  }

  const categories = (catsRes.data ?? []) as Category[];
  const nonSystemCategories = categories.filter((c) => !c.system);
  const budgets = (budgetsRes.data ?? []) as {
    id: string;
    start_date: string;
    end_date: string;
    budget_category_allocations: { id: string; category_id: string; amount: number }[];
  }[];
  const txns = (txnsRes.data ?? []) as Transaction[];

  // Budgets v2: the "₹x / month" line is the category's allocation inside the
  // family's monthly budget for the current month.
  const today = new Date().toISOString().slice(0, 10);
  const currentMonthly =
    budgets.find((b) => b.start_date <= today && b.end_date >= today) ??
    [...budgets].sort((a, b) => b.start_date.localeCompare(a.start_date))[0] ??
    null;
  const monthlyAllocation: Record<string, number> = {};
  for (const a of currentMonthly?.budget_category_allocations ?? []) {
    monthlyAllocation[a.category_id] = a.amount;
  }

  const monthlyAllocationIds: Record<string, string> = {};
  for (const a of currentMonthly?.budget_category_allocations ?? []) {
    monthlyAllocationIds[a.category_id] = a.id;
  }

  // Counts and amounts shown by the delete-and-reassign dialog (mockup
  // shared-confirm-delete-category), scoped to the current month.
  const monthStart = `${today.slice(0, 7)}-01`;
  const tagged: Record<string, number> = {};
  const taggedAmount: Record<string, number> = {};
  for (const t of txns) {
    if (!t.category_id) continue;
    tagged[t.category_id] = (tagged[t.category_id] ?? 0) + 1;
    if (t.date >= monthStart) {
      taggedAmount[t.category_id] = (taggedAmount[t.category_id] ?? 0) + t.amount;
    }
  }

  return (
    <CategoryManagerView
      categories={nonSystemCategories}
      myBudget={monthlyAllocation}
      tagged={tagged}
      taggedAmount={taggedAmount}
      monthlyBudgetId={currentMonthly?.id ?? null}
      allocationIds={monthlyAllocationIds}
      familyId={meRow.family_id}
    />
  );
}