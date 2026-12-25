import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { IconArrowLeft } from "@tabler/icons-react";
import type { Card, Category, Project, Transaction } from "@/lib/types";
import { monthSpan, shiftMonth, todayInIndia } from "@/lib/format";
import { spendPot } from "@/lib/entry-row";
import CategoryTransactionsClient from "@/components/category-transactions-client";

export default async function CategoryTransactionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const isUncategorised = id === "uncategorised";

  let category: Category | null = null;
  if (!isUncategorised) {
    const { data } = await supabase
      .from("categories")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    category = (data as Category | null) ?? null;
    if (!category) notFound();
  }

  const month = todayInIndia().slice(0, 7);
  const cur = monthSpan(month);
  const prev = monthSpan(shiftMonth(month, -1));

  const [txnsRes, catsRes, budgetsRes, membersRes, cardsRes, projectsRes] = await Promise.all([
    (isUncategorised
      ? supabase.from("transactions").select("*").is("category_id", null)
      : supabase.from("transactions").select("*").eq("category_id", id)
    )
      .eq("kind", "pl")
      .gte("date", prev.from)
      .lte("date", cur.to)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("categories").select("*"),
    supabase
      .from("budgets")
      .select("id, type, start_date, end_date, active, budget_category_allocations(category_id, amount)")
      .eq("type", "monthly")
      .eq("active", true),
    supabase.from("users").select("id, name"),
    supabase.from("credit_cards").select("id, name"),
    supabase.from("projects").select("id, name"),
  ]);

  const txns = (txnsRes.data ?? []) as Transaction[];
  const cats = (catsRes.data ?? []) as Category[];
  const budgets = (budgetsRes.data ?? []) as {
    id: string;
    type: "monthly" | "project";
    start_date: string;
    end_date: string;
    active: boolean;
    budget_category_allocations: { category_id: string; amount: number }[];
  }[];
  const members = (membersRes.data ?? []) as { id: string; name: string }[];
  const cards = (cardsRes.data ?? []) as Pick<Card, "id" | "name">[];
  const projects = (projectsRes.data ?? []) as Pick<Project, "id" | "name">[];

  const catName = (cid: string | null) => {
    const c = cats.find((c) => c.id === cid);
    return c ? { name: c.name, color: c.color } : null;
  };

  // Budgets v2: this category's allocation inside the monthly budget that covers
  // the month on screen. A category with no allocation simply has no target.
  const monthBudget = budgets.find((b) => b.start_date <= cur.to && b.end_date >= cur.from);
  const allocation =
    monthBudget?.budget_category_allocations?.find((a) => a.category_id === id) ?? null;

  // Mockup 10 puts the payment method on the second line, because the category is
  // already the page title.
  const txnSubtitle = (t: Transaction): string => {
    const parts: string[] = [];
    if (t.spent_through === "credit_card") {
      const card = cards.find((c) => c.id === t.card_id);
      parts.push(card ? `Credit Card · ${card.name}` : "Credit Card");
    }
    if (t.purse) parts.push(t.purse === "family" ? "Family" : "Personal");
    if (t.scope_type === "project") {
      const project = projects.find((p) => p.id === t.scope_id);
      if (project) parts.push(`Project: ${project.name}`);
    }
    return parts.join(" · ") || (t.type === "revenue" ? "Income" : "Spend");
  };

  const allRows = txns.map((t) => ({
    id: t.id,
    amount: t.amount,
    date: t.date,
    note: t.note,
    categoryName: catName(t.category_id)?.name ?? "Uncategorised",
    categoryColor: catName(t.category_id)?.color ?? null,
    type: t.type,
    creatorName: members.find((m) => m.id === t.created_by)?.name ?? "Family member",
    showCreator: true,
    subtitle: txnSubtitle(t),
    pot: t.type === "expense" || t.type === "interest_expense" ? spendPot(t) : null,
  }));

  return (
    <div className="min-h-screen pb-24">
      <div className="flex items-center gap-3 px-5 pt-5 pb-1">
        <Link href="/app/dashboard" className="icon-btn" style={{ width: 36, height: 36 }} aria-label="Back">
          <IconArrowLeft size={18} stroke={1.8} />
        </Link>
        <div className="flex items-center gap-2">
          <span
            className="h-[10px] w-[10px] rounded-full"
            style={{ background: category?.color ?? "#8A867C" }}
          />
          <h1 className="text-[20px] font-bold">
            {category?.name ?? "Uncategorised"}
          </h1>
        </div>
      </div>

      <CategoryTransactionsClient
        rows={allRows}
        budgetAmount={allocation?.amount ?? null}
      />
    </div>
  );
}
