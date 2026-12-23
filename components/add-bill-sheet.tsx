"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconPlus, IconX } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { parseINR, toINRInput } from "@/lib/format";
import { useEsc } from "@/components/use-esc";
import type { Category } from "@/lib/types";

export function AddBillButton({ categories }: { categories: Category[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        aria-label="Add a bill"
        onClick={() => setOpen(true)}
      >
        <IconPlus size={18} stroke={2.2} />
      </button>
      {open && <AddBillSheet categories={categories} onClose={() => setOpen(false)} />}
    </>
  );
}

export default function AddBillSheet({
  categories,
  onClose,
}: {
  categories: Category[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDay, setDueDay] = useState("1");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [purse, setPurse] = useState<"personal" | "family">("family");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEsc(true, onClose);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amountNum = parseINR(amount);
    const day = Number(dueDay);
    if (!name.trim()) return setError("Give the bill a name.");
    if (!(amountNum > 0)) return setError("Enter the amount.");
    if (!Number.isInteger(day) || day < 1 || day > 31) return setError("Pick a day from 1 to 31.");
    if (!categoryId) return setError("Pick a category.");

    setBusy(true);
    try {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Not logged in");

      const { data: profile } = await supabase
        .from("users")
        .select("family_id")
        .eq("id", auth.user.id)
        .maybeSingle();
      if (!profile?.family_id) throw new Error("You must belong to a family");

      const { error: err } = await supabase.from("recurring_bills").insert({
        family_id: profile.family_id,
        name: name.trim(),
        amount: amountNum,
        category_id: categoryId,
        due_day: day,
        frequency: "monthly",
        active: true,
        purse,
        created_by: auth.user.id,
      });
      if (err) throw err;

      router.refresh();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the bill");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="sheet-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-bill-title"
    >
      <div className="sheet sheet-sticky-action" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        <div className="sheet-head">
          <h2 id="add-bill-title">Add a bill</h2>
          <button type="button" className="close-btn" aria-label="Close" onClick={onClose}>
            <IconX size={16} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="pb-2">
          <label className="field">
            <span className="field-label">What is it</span>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rent, Car EMI, School fees"
              required
            />
          </label>

          <label className="field">
            <span className="field-label">Amount</span>
            <input
              className="input"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(toINRInput(e.target.value))}
              placeholder="0"
              required
            />
          </label>

          <label className="field">
            <span className="field-label">Day of the month it is due</span>
            <input
              className="input"
              type="number"
              min={1}
              max={31}
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              required
            />
          </label>

          <div className="field">
            <span className="field-label">Category</span>
            <div className="flex flex-wrap gap-2">
              {categories
                .filter((c) => c.active && !c.system)
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chip ${categoryId === c.id ? "active" : ""}`}
                    style={
                      categoryId === c.id
                        ? { background: c.color, borderColor: c.color, color: "#fff" }
                        : undefined
                    }
                    onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
                  >
                    {c.name}
                  </button>
                ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Spend type</span>
            <div className="flex gap-2">
              <button
                type="button"
                className={`chip ${purse === "family" ? "active" : ""}`}
                onClick={() => setPurse("family")}
              >
                Family
              </button>
              <button
                type="button"
                className={`chip ${purse === "personal" ? "active" : ""}`}
                onClick={() => setPurse("personal")}
              >
                Personal
              </button>
            </div>
          </div>

          {error && <p className="text-[12.5px] font-semibold t-red mb-3">{error}</p>}

          <div className="sheet-actions">
          <button type="submit" className="btn btn-primary w-full mt-4" disabled={busy}>
            {busy ? "Saving…" : "Add bill"}
          </button>
          </div>
        </form>
      </div>
    </div>
  );
}
