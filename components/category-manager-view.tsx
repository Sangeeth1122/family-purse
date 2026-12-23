"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowsSort,
  IconGripVertical,
  IconPencil,
  IconPlus,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatINR } from "@/lib/format";
import type { Category } from "@/lib/types";
import EditCategorySheet from "@/components/edit-category-sheet";
import DeleteCategoryDialog from "@/components/delete-category-dialog";

export default function CategoryManagerView({
  categories,
  myBudget,
  tagged,
  taggedAmount,
  monthlyBudgetId,
  allocationIds,
  familyId,
}: {
  categories: Category[];
  /** Category id → its allocation in the family's current monthly budget. */
  myBudget: Record<string, number>;
  /** Category id → number of P&L transactions tagged to it. */
  tagged: Record<string, number>;
  /** Category id → amount of those transactions, this month. */
  taggedAmount: Record<string, number>;
  /** The monthly budget allocations are carved out of, when one exists. */
  monthlyBudgetId: string | null;
  /** Category id → its allocation row id in that budget. */
  allocationIds: Record<string, string>;
  familyId: string;
}) {
  const router = useRouter();
  const [order, setOrder] = useState<string[]>(() => categories.filter((c) => c.active).map((c) => c.id));
  const [prevCategoryIds, setPrevCategoryIds] = useState(() =>
    categories.filter((c) => c.active).map((c) => c.id).join(","),
  );
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [creating, setCreating] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);

  const activeCategories = categories.filter((c) => c.active);
  const inactiveCategories = categories.filter((c) => !c.active);

  const categoryIds = activeCategories.map((c) => c.id).join(",");
  if (categoryIds !== prevCategoryIds && dragIndex === null) {
    setPrevCategoryIds(categoryIds);
    setOrder(activeCategories.map((c) => c.id));
  }

  const byId = new Map(categories.map((c) => [c.id, c]));

  async function persist(next: string[]) {
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().rpc("fp_reorder_categories", {
      p_order: next.map((id) => ({ id })),
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      setOrder(activeCategories.map((c) => c.id));
      return;
    }
    router.refresh();
  }

  function onDropAt(index: number) {
    if (dragIndex === null || dragIndex === index) {
      setDragIndex(null);
      setOverIndex(null);
      return;
    }
    const next = [...order];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(index, 0, moved);
    setOrder(next);
    setDragIndex(null);
    setOverIndex(null);
    void persist(next);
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
        <button
          type="button"
          className="icon-btn ml-auto"
          aria-label="Add category"
          onClick={() => setCreating(true)}
        >
          <IconPlus size={19} />
        </button>
      </div>

      <p className="mx-5 mt-3 flex items-start gap-1.5 text-[13.5px] font-semibold t-secondary leading-relaxed">
        <IconArrowsSort size={15} className="shrink-0 mt-[1px]" />
        <span>
          Drag to reorder — this order sets how categories appear everywhere
          {busy && <span className="t-tertiary"> · Reordering…</span>}
        </span>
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
              draggable
              onDragStart={() => setDragIndex(i)}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (overIndex !== i) setOverIndex(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                onDropAt(i);
              }}
              className={`flex items-center gap-2.5 px-3 py-3 rounded-lg transition-shadow ${
                i > 0 ? "border-t" : ""
              } ${overIndex === i && dragIndex !== null && dragIndex !== i ? "shadow-[0_2px_0_var(--text)]" : ""}`}
              style={i > 0 ? { borderColor: "var(--border)" } : undefined}
            >
              <IconGripVertical size={16} className="t-tertiary shrink-0" />
              <span className="dot" style={{ background: c.color }} />
              <div className="flex-1 min-w-0">
                <div className="text-[16px] font-bold truncate">{c.name}</div>
                <div className="text-[13px] font-semibold t-tertiary">
                  {budget > 0 ? `${formatINR(budget)} / month` : "No budget set"}
                </div>
              </div>
              <button
                type="button"
                className="p-1.5 t-secondary"
                aria-label={`Edit ${c.name}`}
                onClick={() => setEditing(c)}
              >
                <IconPencil size={16} />
              </button>
              <button
                type="button"
                className="p-1.5 t-red"
                aria-label={`Delete ${c.name}`}
                onClick={() => setDeleting(c)}
              >
                <IconTrash size={16} />
              </button>
            </div>
          );
        })}
      </div>

      {inactiveCategories.length > 0 && (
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
        System categories such as &ldquo;Interest Paid&rdquo; and &ldquo;Balance
        Write-off&rdquo; power the loan engine and stay fixed.
      </p>

      {creating && (
        <EditCategorySheet
          familyId={familyId}
          monthly={{ budgetId: monthlyBudgetId, allocationId: null, amount: null }}
          onClose={() => setCreating(false)}
        />
      )}
      {editing && (
        <EditCategorySheet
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
          taggedAmount={taggedAmount[deleting.id] ?? 0}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}