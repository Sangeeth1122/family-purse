"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { IconLock } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import AddBudgetSheet, { type EditableBudget } from "@/components/add-budget-sheet";

/**
 * `/app/budgets/[id]/edit` is the same sheet as "Add budget", pre-filled —
 * mockup 31 covers both. Keeping the route means a deep link still works.
 */
export default function BudgetEditPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [budget, setBudget] = useState<EditableBudget | null>(null);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        router.replace("/login");
        return;
      }
      const [{ data: me }, { data: detail }] = await Promise.all([
        supabase.from("users").select("role").eq("id", auth.user.id).maybeSingle(),
        supabase.rpc("fp_get_budget_detail", { p_budget_id: id }),
      ]);
      if (!alive) return;
      setIsAdmin((me as { role?: string } | null)?.role === "admin");
      if (detail) setBudget(detail as EditableBudget);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [id, router]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-current border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen pb-24 px-5 pt-24 text-center">
        <IconLock size={22} className="mx-auto mb-3 t-secondary" />
        <h1 className="text-[19px] font-bold mb-1">Admins only</h1>
        <p className="text-[14px] font-semibold t-secondary leading-relaxed mx-auto max-w-[280px]">
          Creating and editing budgets is kept with family admins.
        </p>
      </div>
    );
  }

  if (!budget) {
    router.replace("/app/budgets");
    return null;
  }

  return (
    <AddBudgetSheet
      variant="page"
      open
      budget={budget}
      onClose={() => router.push(`/app/budgets/${id}`)}
      onDeleted={() => router.push("/app/budgets")}
    />
  );
}
