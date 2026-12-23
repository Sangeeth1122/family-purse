"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IconArrowDown,
  IconArrowLeft,
  IconChevronDown,
  IconChevronUp,
  IconPencil,
  IconPlus,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatINR } from "@/lib/format";
import type { Category } from "@/lib/types";
import CategoryForm from "@/components/category-form";
import DeleteCategoryDialog from "@/components/delete-category-dialog";

export default function CategoryManagerView({
  categories,
  myBudget,
  tagged,
  monthlyBudgetId,
  allocationIds,
  familyId,
  isAdmin,
}: {
  categories: Category[];
  /** Category id → its allocation in the family's current monthly budget. */
  myBudget: Record<string, number>;
  /** Category id → how many entries use it, everyone's included. */
  tagged: Record<string, number>;
  /** The monthly budget allocations are carved out of, when one exists. */
  monthlyBudgetId: string | null;
  /** Category id → its allocation row id in that budget. */
  allocationIds: Record<string, string>;
  familyId: string;
  /** Someone the admin lets set budgets may mark what is essential, no more. */
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [order, setOrder] = useState<string[]>(() => categories.filter((c) => c.active).map((c) => c.id));
  const [prevCategoryIds, setPrevCategoryIds] = useState(() =>
    categories.filter((c) => c.active).map((c) => c.id).join(","),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [creating, setCreating] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  const activeCategories = categories.filter((c) => c.active);
  const inactiveCategories = categories.filter((c) => !c.active);

  const categoryIds = activeCategories.map((c) => c.id).join(",");
  if (categoryIds !== prevCategoryIds) {
    setPrevCategoryIds(categoryIds);
    setOrder(activeCategories.map((c) => c.id));
  }

  const byId = new Map(categories.map((c) => [c.id, c]));

  /** Arrows rather than dragging: a phone browser does not drag list rows. */
  async function move(index: number, by: -1 | 1) {
    const next = [...order];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setOrder(next);
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().rpc("fp_reorder_categories", {
      p_order: [...next, ...inactiveCategories.map((c) => c.id)].map((id) => ({ id })),
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      setOrder(activeCategories.map((c) => c.id));
      return;
    }
    router.refresh();
  }

  async function setEssential(category: Category) {
    setToggling(category.id);
    setError(null);
    const { error: err } = await createClient().rpc("fp_set_category_essential", {
      p_category: category.id,
      p_essential: !category.essential,
    });
    setToggling(null);
    if (err) setError(err.message);
    else router.refresh();
  }

  async function toggleActive(category: Category) {
    setToggling(category.id);
    setError(null);
    try {
      const { error: err } = await createClient()
        .from("categories")
        .update({ active: !category.active })
        .eq("id", category.id);
      if (err) throw new Error(err.message);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update category");
    } finally {
      setToggling(null);
    }
  }

  return (
    <div className="min-h-screen pb-24">
      <div className="flex items-center gap-3 px-5 pt-5 pb-1">
        <Link href="/app/profile" className="icon-btn" aria-label="Back">
          <IconArrowLeft size={18} stroke={1.8} />
        </Link>
        <h1 className="text-[19px] font-bold">Categories</h1>
        {isAdmin && (
          <button
            type="button"
            className="icon-btn ml-auto"
            aria-label="Add category"
            onClick={() => setCreating(true)}
          >
            <IconPlus size={19} />
          </button>
        )}
      </div>

      <p className="mx-5 mt-3 text-[13.5px] font-semibold t-secondary leading-relaxed">
        Tap Essential or Chose to on a category to change how reports count it.
        {isAdmin && " The arrows set the order categories appear in."}
      </p>
      {error && <p className="mx-5 mt-2 text-[14px] font-semibold t-red">{error}</p>}

      <div className="card mx-5 mt-3 p-1.5">
        {order.map((id, i) => {
          const c = byId.get(id);
          if (!c) return null;
          const budget = myBudget[c.id] ?? 0;
          return (
            <div
              key={c.id}
              className={`px-3 py-3 ${i > 0 ? "border-t" : ""}`}
              style={i > 0 ? { borderColor: "var(--border)" } : undefined}
            >
              <div className="flex items-center gap-2.5">
              <span className="dot" style={{ background: c.color }} />
              <div className="flex-1 min-w-0">
                <div className="text-[16px] font-bold truncate">{c.name}</div>
                <div className="text-[13px] font-semibold t-tertiary">
                  {budget > 0 ? `${formatINR(budget)} / month` : "No budget set"}
                </div>
              </div>
                <button
                  type="button"
                  className="chip"
                  aria-label={`${c.name} is ${c.essential ? "essential" : "something you chose to buy"}. Change`}
                  disabled={toggling === c.id}
                  onClick={() => setEssential(c)}
                >
                  {c.essential ? "Essential" : "Chose to"}
                </button>
              </div>
              {isAdmin && (
                <div className="flex items-center justify-end gap-1 mt-2">
                  <button
                    type="button"
                    className="p-2 t-secondary disabled:opacity-30"
                    aria-label={`Move ${c.name} up`}
                    disabled={busy || i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <IconChevronUp size={18} />
                  </button>
                  <button
                    type="button"
                    className="p-2 t-secondary disabled:opacity-30"
                    aria-label={`Move ${c.name} down`}
                    disabled={busy || i === order.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <IconChevronDown size={18} />
                  </button>
                  <button type="button" className="p-2 t-secondary" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                    <IconPencil size={17} />
                  </button>
                  <button type="button" className="p-2 t-red" aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}>
                    <IconTrash size={17} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isAdmin && inactiveCategories.length > 0 && (
        <div className="card mx-5 mt-3 p-1.5">
          <div className="flex items-center gap-2 px-3 py-3">
            <IconArrowDown size={16} className="t-tertiary" />
            <span className="text-[14px] font-bold uppercase tracking-wide t-secondary">
              Inactive ({inactiveCategories.length})
            </span>
          </div>
          {inactiveCategories.map((c) => {
            const budget = myBudget[c.id] ?? 0;
            return (
              <div
                key={c.id}
                className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-shadow border-t`}
                style={{ borderColor: "var(--border)", opacity: 0.5 }}
              >
                <span className="dot" style={{ background: c.color }} />
                <div className="flex-1 min-w-0">
                  <div className="text-[16px] font-bold truncate">{c.name}</div>
                  <div className="text-[13px] font-semibold t-tertiary">
                    {budget > 0 ? `${formatINR(budget)} / month` : "No budget set"}
                  </div>
                </div>
                <button
                  type="button"
                  className="p-1.5 t-green"
                  aria-label={`Reactivate ${c.name}`}
                  onClick={() => toggleActive(c)}
                  disabled={toggling === c.id}
                >
                  {toggling === c.id ? <IconX size={16} /> : <IconArrowDown size={16} />}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {isAdmin && (
        <>
          <button
            type="button"
            className="card mx-5 mt-3 w-[calc(100%-40px)] p-4 flex items-center justify-center gap-2 text-[15px] font-bold t-secondary"
            style={{ borderStyle: "dashed" }}
            onClick={() => setCreating(true)}
          >
            <IconPlus size={17} /> Add category
          </button>

          <p className="mx-5 mt-5 text-[13px] font-semibold t-tertiary leading-relaxed">
            Deleting a category that still has transactions asks you to reassign them first.
            Built-in ones such as &ldquo;Interest Paid&rdquo; and &ldquo;Balance
            Write-off&rdquo; power the loan engine and stay fixed.
          </p>
        </>
      )}

      {creating && (
        <CategoryForm
          familyId={familyId}
          monthly={{ budgetId: monthlyBudgetId, allocationId: null, amount: null }}
          onClose={() => setCreating(false)}
        />
      )}
      {editing && (
        <CategoryForm
          familyId={familyId}
          category={editing}
          monthly={{
            budgetId: monthlyBudgetId,
            allocationId: allocationIds[editing.id] ?? null,
            amount: myBudget[editing.id] ?? null,
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <DeleteCategoryDialog
          category={deleting}
          options={categories.filter((c) => c.id !== deleting.id)}
          tagged={tagged[deleting.id] ?? 0}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}