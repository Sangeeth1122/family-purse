"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { dateInIndia, formatINR, parseINR, todayInIndia, toINRInput } from "@/lib/format";
import type { Budget, Category } from "@/lib/types";
import FormPage from "@/components/form-page";
import { Choice } from "@/components/ui";

type BudgetType = "monthly" | "project" | "specific";

const TYPES: { id: BudgetType; label: string }[] = [
  { id: "monthly", label: "The month" },
  { id: "specific", label: "Something specific" },
  { id: "project", label: "A project" },
];

const TYPE_HINT: Record<BudgetType, string> = {
  monthly: "The family's budget for one month. Counts Family spends.",
  specific: "A trip, a festival, a big purchase. Its spends stay out of the monthly budget.",
  project: "A spending limit for one project.",
};

export type EditableBudget = {
  budget: Budget & { mine: boolean };
  allocations: { id: string; category_id: string; amount: number }[];
};

function monthOptions() {
  const opts: { value: string; label: string }[] = [];
  const [year, month] = todayInIndia().split("-").map(Number);
  for (let i = -12; i <= 12; i++) {
    const d = new Date(year, month - 1 + i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleString("en-IN", { month: "long", year: "numeric" });
    opts.push({ value, label });
  }
  return opts;
}

function getMonthBounds(monthValue: string): { start: string; end: string } {
  const [year, month] = monthValue.split("-").map(Number);
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0);
  const end = `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, "0")}-${String(
    lastDay.getDate(),
  ).padStart(2, "0")}`;
  return { start, end };
}

/**
 * Creating or changing a budget. It is the longest form in the app and is a
 * screen, never a sheet: as a sheet it locked up an iPhone.
 */
export default function BudgetForm({
  budget,
  familyBudgets,
  projects,
  categories,
}: {
  budget?: EditableBudget;
  /** Whether this person may set the monthly and project budgets. */
  familyBudgets: boolean;
  projects: { id: string; name: string; created_at: string }[];
  categories: Pick<Category, "id" | "name" | "color">[];
}) {
  const router = useRouter();
  const editing = !!budget;

  const [type, setType] = useState<BudgetType>(
    budget
      ? budget.budget.specific
        ? "specific"
        : budget.budget.type
      : familyBudgets
        ? "monthly"
        : "specific",
  );
  const [shared, setShared] = useState(budget?.budget.shared ?? true);
  const [typedName, setName] = useState<string | null>(budget?.budget.name ?? null);
  const [totalAmount, setTotalAmount] = useState(
    budget?.budget.total_amount ? String(budget.budget.total_amount) : "",
  );
  const [month, setMonth] = useState(
    budget?.budget.start_date ? budget.budget.start_date.slice(0, 7) : todayInIndia().slice(0, 7),
  );
  const [startDate, setStartDate] = useState(budget?.budget.start_date ?? "");
  const [endDate, setEndDate] = useState(budget?.budget.end_date ?? "");
  const [projectId, setProjectId] = useState(budget?.budget.project_id ?? "");
  /** Category id → amount as typed. A category left blank gets no allocation. */
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries((budget?.allocations ?? []).map((a) => [a.category_id, String(a.amount)])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = budget ? `/app/budgets/${budget.budget.id}` : "/app/budgets";

  // A monthly budget is named after its month unless you say otherwise.
  const name = typedName ?? (type === "monthly" ? (monthOptions().find((m) => m.value === month)?.label ?? "") : "");

  const totalAmountNum = parseINR(totalAmount);
  const allocatedTotal = Object.values(amounts).reduce((s, v) => s + parseINR(v), 0);
  const unallocated = totalAmountNum - allocatedTotal;
  const overAllocated = unallocated < 0;

  const existingByCategory = new Map((budget?.allocations ?? []).map((a) => [a.category_id, a]));

  function validate(): string | null {
    if (!name.trim()) return "Enter a budget name.";
    if (totalAmountNum <= 0) return "Total amount must be greater than zero.";
    if (type === "monthly" && !month) return "Pick a month.";
    if (type !== "monthly") {
      if (type === "project" && !projectId) return "Pick a project.";
      if (!startDate || !endDate) return "Pick a start and end date.";
      if (endDate < startDate) return "The end date cannot be before the start date.";
    }
    if (overAllocated) return "Allocations add up to more than the total.";
    return null;
  }

  async function save() {
    setError(null);
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      let budgetId: string;

      if (editing) {
        budgetId = budget!.budget.id;
        const { error: err } = await supabase.rpc("fp_update_budget", {
          p_budget_id: budgetId,
          p_name: name.trim(),
          p_total_amount: totalAmountNum,
          ...(type === "monthly" ? {} : { p_start_date: startDate, p_end_date: endDate }),
          ...(type === "specific" ? { p_shared: shared } : {}),
        });
        if (err) throw new Error(err.message);
      } else {
        const bounds = type === "monthly" ? getMonthBounds(month) : { start: startDate, end: endDate };
        const { data, error: err } = await supabase.rpc("fp_create_budget", {
          p_name: name.trim(),
          p_type: type === "monthly" ? "monthly" : "project",
          p_total_amount: totalAmountNum,
          p_start_date: bounds.start,
          p_end_date: bounds.end,
          p_project_id: type === "project" ? projectId : null,
          p_specific: type === "specific",
          p_shared: type === "specific" ? shared : true,
        });
        if (err) throw new Error(err.message);
        budgetId = data as string;
      }

      // One pass over every category: add, update or remove its allocation so the
      // sheet's blank-means-none rule holds.
      for (const c of categories) {
        const amount = parseINR(amounts[c.id] ?? "");
        const existing = existingByCategory.get(c.id);
        if (amount > 0 && existing) {
          if (amount !== existing.amount) {
            const { error: err } = await supabase.rpc("fp_update_budget_allocation", {
              p_allocation_id: existing.id,
              p_amount: amount,
            });
            if (err) throw new Error(err.message);
          }
        } else if (amount > 0) {
          const { error: err } = await supabase.rpc("fp_add_budget_allocation", {
            p_budget_id: budgetId,
            p_category_id: c.id,
            p_amount: amount,
          });
          if (err) throw new Error(err.message);
        } else if (existing) {
          const { error: err } = await supabase.rpc("fp_remove_budget_allocation", {
            p_allocation_id: existing.id,
          });
          if (err) throw new Error(err.message);
        }
      }

      router.push(`/app/budgets/${budgetId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormPage
      title={editing ? "Edit budget" : "Add budget"}
      back={back}
      submit="Save budget"
      busy={busy}
      error={error}
      disabled={overAllocated}
      onSubmit={save}
    >
      {!editing && (
        <Choice<BudgetType>
          label="What is it for"
          value={type}
          options={familyBudgets ? TYPES : TYPES.filter((t) => t.id === "specific")}
          onChange={setType}
          hint={TYPE_HINT[type]}
        />
      )}

      <div className="field">
        <span className="field-label">Name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={
            type === "monthly" ? "e.g. January 2027" : type === "project" ? "e.g. Batch 14" : "e.g. Goa trip"
          }
          maxLength={60}
          required
        />
      </div>

      <div className="field">
        <span className="field-label">Total amount</span>
        <input
          className="input num"
          inputMode="decimal"
          value={totalAmount}
          onChange={(e) => setTotalAmount(toINRInput(e.target.value))}
          placeholder="₹0"
          required
        />
      </div>

      {type === "monthly" ? (
        <div className="field">
          <span className="field-label">Month</span>
          <select
            className="input"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            required
            disabled={editing}
          >
            <option value="">Select month</option>
            {monthOptions().map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          {editing && <p className="field-hint">A monthly budget&apos;s month cannot be changed.</p>}
        </div>
      ) : (
        <>
          {type === "project" && (
            <div className="field">
              <span className="field-label">Project</span>
              <select
                className="input"
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  const p = projects.find((x) => x.id === e.target.value);
                  if (p && !startDate) setStartDate(dateInIndia(new Date(p.created_at)));
                }}
                required
                disabled={editing}
              >
                <option value="">Select project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="date-row">
            <div className="field">
              <span className="field-label">Start date</span>
              <input
                className="input"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <span className="field-label">End date</span>
              <input
                className="input"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
            </div>
          </div>
        </>
      )}

      {type === "specific" && (!budget || budget.budget.mine) && (
        <Choice
          label="Who sees it"
          value={shared ? "family" : "personal"}
          options={[
            { id: "family", label: "Family" },
            { id: "personal", label: "Personal" },
          ]}
          onChange={(v) => setShared(v === "family")}
          hint={
            shared
              ? "Everyone in the family can see it and add spends to it."
              : "Only you see it and its spends."
          }
        />
      )}

      <div className="alloc-head">
        <span>Category allocations</span>
        <span className={`alloc-remaining ${overAllocated ? "over" : ""}`}>
          {overAllocated
            ? `${formatINR(-unallocated)} over-allocated`
            : `${formatINR(unallocated)} left to allocate`}
        </span>
      </div>

      <div className="alloc-list">
        {categories.length === 0 ? (
          <div className="alloc-row">
            <span className="alloc-name t-tertiary">No categories yet</span>
          </div>
        ) : (
          categories.map((c) => (
            <div key={c.id} className="alloc-row">
              <span className="dot" style={{ background: c.color }} />
              <span className="alloc-name">{c.name}</span>
              <input
                className="alloc-input"
                inputMode="decimal"
                aria-label={`${c.name} allocation`}
                value={amounts[c.id] ?? ""}
                onChange={(e) => setAmounts({ ...amounts, [c.id]: toINRInput(e.target.value) })}
                placeholder="—"
              />
            </div>
          ))
        )}
      </div>

      <p className="field-hint mb-5">Optional. A category left blank still counts in the total.</p>
    </FormPage>
  );
}
