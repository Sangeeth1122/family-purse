"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseINR, toINRInput } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { Category, RecurringBill } from "@/lib/types";
import ConfirmDialog from "@/components/confirm-dialog";
import FormPage from "@/components/form-page";
import { Choice, Toggle } from "@/components/ui";

export default function BillForm({
  bill,
  categories,
  meId,
  familyId,
}: {
  bill?: RecurringBill;
  categories: Pick<Category, "id" | "name" | "color">[];
  meId: string;
  familyId: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(bill ? String(bill.amount) : "");
  const [day, setDay] = useState(bill ? String(bill.due_day) : "1");
  const [categoryId, setCategoryId] = useState(bill?.category_id ?? "");
  const [purse, setPurse] = useState<"personal" | "family">(bill?.purse ?? "family");
  const [active, setActive] = useState(bill?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  function done(err: { message: string } | null, count: number | null) {
    setBusy(false);
    // Row rules turn a change that is not allowed into "nothing changed".
    if (err || count === 0) {
      setError(err?.message ?? "Only the person who added this bill, or an admin, can change it.");
      return;
    }
    router.push("/app/bills");
    router.refresh();
  }

  async function save() {
    const dueDay = Number(day);
    if (!(parseINR(amount) > 0)) return setError("Enter the amount.");
    if (!(dueDay >= 1 && dueDay <= 31)) return setError("Pick a day from 1 to 31.");
    if (!categoryId) return setError("Pick a category.");
    setError(null);
    setBusy(true);
    const row = { name: name.trim(), amount: parseINR(amount), due_day: dueDay, category_id: categoryId, purse, active };
    const table = createClient().from("recurring_bills");
    const { error: err, count } = bill
      ? await table.update(row, { count: "exact" }).eq("id", bill.id)
      : await table.insert(
          { ...row, family_id: familyId, frequency: "monthly", created_by: meId },
          { count: "exact" },
        );
    done(err, count);
  }

  async function remove() {
    setBusy(true);
    const { error: err, count } = await createClient()
      .from("recurring_bills")
      .delete({ count: "exact" })
      .eq("id", bill!.id);
    setRemoving(false);
    done(err, count);
  }

  return (
    <FormPage
      title={bill ? "Edit bill" : "Add bill"}
      back="/app/bills"
      submit={bill ? "Save changes" : "Add bill"}
      busy={busy}
      error={error}
      disabled={!name.trim()}
      onSubmit={save}
      footer={
        bill && (
          <>
            <button type="button" className="btn btn-danger w-full" onClick={() => setRemoving(true)}>
              Delete bill
            </button>
            {removing && (
              <ConfirmDialog
                title="Delete this bill?"
                action="Delete"
                danger
                busy={busy}
                onClose={() => setRemoving(false)}
                onConfirm={remove}
              >
                It stops reminding you. What was already logged from it stays in your entries.
              </ConfirmDialog>
            )}
          </>
        )
      }
    >
      <label className="field">
        <span className="field-label">What is it</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Rent, School fees"
          maxLength={60}
          required
        />
        {!bill && (
          <span className="field-hint block">Loan EMIs go under Loans, so the app can track what is left.</span>
        )}
      </label>
      <div className="date-row">
        <label className="field">
          <span className="field-label">Amount</span>
          <input
            className="input"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(toINRInput(e.target.value))}
            placeholder="0"
          />
        </label>
        <label className="field">
          <span className="field-label">Due on day</span>
          <input
            className="input"
            inputMode="numeric"
            value={day}
            onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
          />
        </label>
      </div>
      <Choice
        label="Category"
        value={categoryId}
        options={categories.map((c) => ({ id: c.id, label: c.name }))}
        onChange={setCategoryId}
      />
      <Choice
        label="Spend type"
        value={purse}
        options={[
          { id: "personal", label: "Personal" },
          { id: "family", label: "Family" },
        ]}
        onChange={setPurse}
        hint={purse === "family" ? "Everyone in the family sees this bill." : "Only you see this bill."}
      />
      {bill && (
        <div className="mb-3">
          <Toggle label="Remind me" hint="Switch off for a bill that has paused." on={active} onChange={setActive} />
        </div>
      )}
    </FormPage>
  );
}
