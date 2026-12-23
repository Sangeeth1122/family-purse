"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useEsc } from "@/components/use-esc";
import { useRouter } from "next/navigation";
import { IconPlus, IconX, IconCalendar, IconFolderOpen, IconArrowLeft } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatINR, parseINR, toINRInput } from "@/lib/format";
import type { Category } from "@/lib/types";

/** The shape the edit route hands back from `fp_get_budget_detail`. */
export type EditableBudget = {
  budget: {
    id: string;
    name: string;
    type: "monthly" | "project";
    total_amount: number;
    start_date: string;
    end_date: string;
    project_id: string | null;
    active: boolean;
  };
  allocations: { id: string; category_id: string; amount: number }[];
};

function monthOptions() {
  const opts: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = -12; i <= 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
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

/** Both triggers go to /app/budgets/new, a full screen rather than a sheet. */
export function AddBudgetButton({ className = "" }: { className?: string } = {}) {
  return (
    <Link href="/app/budgets/new" className={`icon-btn ${className}`} aria-label="Add budget">
      <IconPlus size={18} />
    </Link>
  );
}

/** The dashed "Add budget" row at the foot of mockup 29. */
export function AddBudgetRow() {
  return (
    <Link href="/app/budgets/new" className="btn btn-ghost w-full">
      <IconPlus size={16} /> Add budget
    </Link>
  );
}

export default function AddBudgetSheet({
  open,
  onClose,
  budget,
  onDeleted,
  variant = "sheet",
}: {
  open: boolean;
  onClose: () => void;
  budget?: EditableBudget | null;
  /** Edit mode only: called after the budget has been deactivated. */
  onDeleted?: () => void;
  /**
   * "page" renders the same form as an ordinary screen: no overlay, no
   * scroll lock on the page behind, no sticky action bar, no keyboard-aware
   * sizing. This form is the tallest in the app and the one people fill in
   * with the keyboard up, and it froze a phone as a sheet. A screen that
   * scrolls the way every other screen scrolls cannot.
   */
  variant?: "sheet" | "page";
}) {
  const router = useRouter();
  const editing = !!budget;

  const [type, setType] = useState<"monthly" | "project">(budget?.budget.type ?? "monthly");
  const [name, setName] = useState(budget?.budget.name ?? "");
  const [totalAmount, setTotalAmount] = useState(
    budget?.budget.total_amount ? String(budget.budget.total_amount) : "",
  );
  const [month, setMonth] = useState(
    budget?.budget.start_date ? budget.budget.start_date.slice(0, 7) : "",
  );
  const [startDate, setStartDate] = useState(budget?.budget.start_date ?? "");
  const [endDate, setEndDate] = useState(budget?.budget.end_date ?? "");
  const [projectId, setProjectId] = useState(budget?.budget.project_id ?? "");
  /** Category id → amount as typed. A category left blank gets no allocation. */
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries((budget?.allocations ?? []).map((a) => [a.category_id, String(a.amount)])),
  );
  const [categories, setCategories] = useState<Category[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string; created_at: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEsc(variant === "sheet", onClose);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();
    (async () => {
      const [{ data: cats }, { data: projs }] = await Promise.all([
        supabase.from("categories").select("*").eq("system", false).eq("active", true).order("sort_order"),
        supabase.from("projects").select("id, name, created_at").eq("status", "active"),
      ]);
      if (!alive) return;
      if (cats) setCategories(cats as Category[]);
      if (projs) setProjects(projs as { id: string; name: string; created_at: string }[]);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const totalAmountNum = parseINR(totalAmount);
  const allocatedTotal = Object.values(amounts).reduce((s, v) => s + parseINR(v), 0);
  const unallocated = totalAmountNum - allocatedTotal;
  const overAllocated = unallocated < 0;

  const existingByCategory = new Map(
    (budget?.allocations ?? []).map((a) => [a.category_id, a]),
  );

  function validate(): string | null {
    if (!name.trim()) return "Enter a budget name.";
    if (totalAmountNum <= 0) return "Total amount must be greater than zero.";
    if (type === "monthly" && !month) return "Pick a month.";
    if (type === "project") {
      if (!projectId) return "Pick a project.";
      if (!startDate || !endDate) return "Pick a start and end date.";
      if (endDate < startDate) return "The end date cannot be before the start date.";
    }
    if (overAllocated) return "Allocations add up to more than the total.";
    return null;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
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
          ...(type === "project" ? { p_start_date: startDate, p_end_date: endDate } : {}),
        });
        if (err) throw new Error(err.message);
      } else {
        const bounds =
          type === "monthly" ? getMonthBounds(month) : { start: startDate, end: endDate };
        const { data, error: err } = await supabase.rpc("fp_create_budget", {
          p_name: name.trim(),
          p_type: type,
          p_total_amount: totalAmountNum,
          p_start_date: bounds.start,
          p_end_date: bounds.end,
          p_project_id: type === "project" ? projectId : null,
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

      onClose();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!editing) return;
    setError(null);
    setBusy(true);
    const { error: err } = await createClient().rpc("fp_set_budget_active", {
      p_budget_id: budget!.budget.id,
      p_active: false,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    onDeleted?.();
    router.refresh();
  }

  const formBody = (
    <>

            <div className="field">
              <span className="field-label">Budget type</span>
              <div className="type-row">
                <button
                  type="button"
                  className={`type-chip ${type === "monthly" ? "active" : ""}`}
                  disabled={editing}
                  onClick={() => setType("monthly")}
                >
                  <IconCalendar size={16} stroke={1.8} /> Monthly
                </button>
                <button
                  type="button"
                  className={`type-chip ${type === "project" ? "active" : ""}`}
                  disabled={editing}
                  onClick={() => setType("project")}
                >
                  <IconFolderOpen size={16} stroke={1.8} /> Project
                </button>
              </div>
              <p className="field-hint">
                {editing
                  ? "A budget's type is fixed once it exists."
                  : "A monthly budget repeats each month. A project budget runs once, between two dates, and can be linked to a project."}
              </p>
            </div>

            <div className="field">
              <span className="field-label">Name</span>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === "monthly" ? "e.g. August 2026" : "e.g. Goa Trip"}
                maxLength={60}
                required
              />
            </div>

            <div className="field">
              <span className="field-label">Total amount</span>
              <div className="relative">
                <span
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  ₹
                </span>
                <input
                  className="input pl-9 num"
                  inputMode="decimal"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(toINRInput(e.target.value))}
                  placeholder="0"
                  required
                />
              </div>
              <p className="field-hint">
                The pot the whole period draws from. Category allocations are carved out of
                this, and anything left over stays as unallocated headroom.
              </p>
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
                <div className="field">
                  <span className="field-label">Project</span>
                  <select
                    className="input"
                    value={projectId}
                    onChange={(e) => {
                      setProjectId(e.target.value);
                      const p = projects.find((x) => x.id === e.target.value);
                      if (p && !startDate) setStartDate(p.created_at.slice(0, 10));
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
                <div className="date-row" style={{ marginBottom: 20 }}>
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
                      onChange={(e) =>
                        setAmounts({ ...amounts, [c.id]: toINRInput(e.target.value) })
                      }
                      placeholder="—"
                    />
                  </div>
                ))
              )}
            </div>

            <p className="field-hint">
              Leave a category blank to give it no allocation — its spend still counts against
              the budget total, under unallocated. Allocations cannot add up to more than the
              total; the counter above turns red and Save is blocked if they do.
            </p>

            {error && <p className="text-[14px] font-semibold t-red mt-3">{error}</p>}

            <div className="sheet-actions">
              <div className="flex gap-2.5 mt-5">
                <button className="btn btn-primary flex-1" disabled={busy || overAllocated}>
                  {busy ? "Saving…" : "Save budget"}
                </button>
                {editing && (
                  <button
                    type="button"
                    className="btn btn-danger flex-1"
                    disabled={busy}
                    onClick={onDelete}
                  >
                    Delete budget
                  </button>
                )}
              </div>
            </div>
    </>
  );

  if (!open) return null;

  const title = editing ? "Edit budget" : "Add budget";

  if (variant === "page") {
    return (
      <div className="min-h-screen pb-24">
        <div className="flex items-center gap-3 px-5 pt-5 pb-3">
          <button type="button" className="icon-btn" aria-label="Back" onClick={onClose}>
            <IconArrowLeft size={18} />
          </button>
          <h1 className="text-[22px] font-bold" style={{ letterSpacing: "-0.01em" }}>
            {title}
          </h1>
        </div>
        <div className="px-5">
          <form onSubmit={onSubmit}>{formBody}</form>
        </div>
      </div>
    );
  }

  return (
    <div className="sheet-overlay" role="dialog" aria-modal="true" aria-labelledby="add-budget-title">
      <div className="sheet-wrap">
        <div className="sheet sheet-sticky-action">
          <div className="handle" />
          <div className="sheet-head">
            <h2 id="add-budget-title">{title}</h2>
            <button type="button" className="close-btn" aria-label="Close" onClick={onClose}>
              <IconX size={16} />
            </button>
          </div>

          <form onSubmit={onSubmit}>{formBody}</form>
        </div>
      </div>
    </div>
  );
}
