"use client";

import { useState } from "react";
import { useEsc } from "@/components/use-esc";
import { useRouter } from "next/navigation";
import { IconCheck, IconX } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { parseINR, toINRInput } from "@/lib/format";
import type { Category } from "@/lib/types";

const SWATCHES = ["#B0562F", "#C79A3A", "#4A7A5E", "#3E7CA6", "#7A6FA8", "#B0567F", "#5C6B73", "#8A867C"];

/** The category's slice of the family's current monthly budget (Budgets v2). */
export type MonthlyAllocation = {
  /** The monthly budget the allocation belongs to, or null when none exists yet. */
  budgetId: string | null;
  /** The existing allocation row for this category, if it has one. */
  allocationId: string | null;
  amount: number | null;
};

export default function EditCategorySheet({
  familyId,
  category,
  monthly,
  onClose,
}: {
  familyId: string;
  category?: Category;
  monthly?: MonthlyAllocation;
  onClose: () => void;
}) {
  const router = useRouter();
  const editing = category !== undefined;
  const [name, setName] = useState(category?.name ?? "");
  const [color, setColor] = useState(category?.color ?? SWATCHES[0]);
  const [budgetOn, setBudgetOn] = useState((monthly?.amount ?? 0) > 0);
  const [budgetAmount, setBudgetAmount] = useState(
    monthly?.amount ? String(monthly.amount) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canBudget = Boolean(monthly?.budgetId);

  /** Create, update or clear the category's allocation in the monthly budget. */
  async function syncAllocation(
    supabase: ReturnType<typeof createClient>,
    categoryId: string,
  ) {
    if (!monthly?.budgetId) return;
    const amount = parseINR(budgetAmount);
    if (budgetOn && amount > 0) {
      if (monthly.allocationId) {
        const { error } = await supabase.rpc("fp_update_budget_allocation", {
          p_allocation_id: monthly.allocationId,
          p_amount: amount,
        });
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase.rpc("fp_add_budget_allocation", {
          p_budget_id: monthly.budgetId,
          p_category_id: categoryId,
          p_amount: amount,
        });
        if (error) throw new Error(error.message);
      }
    } else if (monthly.allocationId) {
      const { error } = await supabase.rpc("fp_remove_budget_allocation", {
        p_allocation_id: monthly.allocationId,
      });
      if (error) throw new Error(error.message);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (budgetOn && canBudget && parseINR(budgetAmount) <= 0) {
      setError("Enter a monthly budget, or switch it off.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      let categoryId = category?.id ?? "";
      if (editing) {
        const { error } = await supabase
          .from("categories")
          .update({ name: name.trim(), color })
          .eq("id", category!.id);
        if (error) throw new Error(error.message);
      } else {
        const { data, error } = await supabase
          .from("categories")
          .insert({ family_id: familyId, name: name.trim(), color, system: false, sort_order: 99 })
          .select("id")
          .single();
        if (error) throw new Error(error.message);
        categoryId = (data as { id: string }).id;
      }
      if (canBudget) await syncAllocation(supabase, categoryId);
      onClose();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  useEsc(true, onClose);

  return (
    <div
      className="sheet-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-category-title"
    >
      <div className="sheet sheet-category sheet-sticky-action" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        <div className="sheet-head">
          <h2 id="edit-category-title">{editing ? "Edit category" : "Add category"}</h2>
          <button type="button" className="close-btn" aria-label="Close" onClick={onClose}>
            <IconX size={16} />
          </button>
        </div>

        <form onSubmit={onSubmit}>
          <div>
            <label className="field">
              <span className="field-label">Name</span>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Subscriptions"
                maxLength={40}
                required
              />
            </label>

            <div className="field">
              <span className="field-label">Color</span>
              <div className="flex gap-3 flex-wrap">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Colour ${c}`}
                    aria-pressed={color === c}
                    className={`swatch ${color === c ? "selected" : ""}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                  >
                    {color === c && <IconCheck size={14} stroke={2.5} />}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <div className="flex items-center justify-between">
                <span className="field-label" style={{ margin: 0 }}>
                  Set a monthly budget
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={budgetOn}
                  aria-label="Set a monthly budget"
                  className={`toggle ${budgetOn ? "on" : ""}`}
                  disabled={!canBudget}
                  style={!canBudget ? { opacity: 0.4, cursor: "not-allowed" } : undefined}
                  onClick={() => setBudgetOn((v) => !v)}
                >
                  <span className="knob" />
                </button>
              </div>
              {!canBudget && (
                <p className="field-hint">
                  There is no monthly budget for this month yet. Create one under Manage →
                  Budgets, then a category can take a slice of it.
                </p>
              )}
            </div>

            {canBudget && budgetOn && (
              <div className="field">
                <input
                  className="input num"
                  inputMode="decimal"
                  value={budgetAmount}
                  onChange={(e) => setBudgetAmount(toINRInput(e.target.value))}
                  placeholder="₹ 0"
                />
                <p className="field-hint">
                  This is the category&apos;s allocation out of the monthly budget. Used for the
                  pace forecast on your dashboard.
                </p>
              </div>
            )}

            {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}

            <div className="sheet-actions">
              <button className="btn btn-primary w-full" disabled={busy || !name.trim()}>
                {busy ? "Saving…" : "Save category"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
