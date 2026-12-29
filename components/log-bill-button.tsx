"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatINR, todayInIndia, parseINR, toINRInput } from "@/lib/format";
import ConfirmDialog from "@/components/confirm-dialog";
import { useRpc } from "@/components/use-rpc";
import { createClient } from "@/lib/supabase/client";
import { Choice } from "@/components/ui";
import type { AccountItem } from "@/lib/types";

/**
 * Confirms a recurring bill as a spend. The amount is already filled in, and
 * can be changed for the bills that differ a little each month.
 */
export default function LogBillButton({ billId, amount }: { billId: string; amount: number }) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(amount));
  const [date, setDate] = useState(todayInIndia());
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [from, setFrom] = useState("");

  async function show() {
    setOpen(true);
    const { data } = await createClient().rpc("fp_list_accounts");
    const list = ((data ?? []) as AccountItem[]).filter((a) => a.status === "active");
    setAccounts(list);
    // Bills mostly leave the bank, whatever the last spend was paid with.
    const start = list.find((a) => a.mine && a.type !== "cash") ?? list[0];
    setFrom((f) => f || (start?.id ?? ""));
  }

  async function log() {
    if (!(parseINR(value) > 0)) return setError("Enter the amount.");
    const ok = await call("fp_log_recurring_bill", {
      p_bill_id: billId,
      p_date: date,
      p_amount: parseINR(value),
      p_account: from || null,
    });
    if (!ok) return;
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button type="button" className="chip shrink-0" onClick={show}>
        Log it
      </button>
      {open && (
        <ConfirmDialog
          title="Paid this bill?"
          action="Log it"
          busy={busy}
          error={error}
          onClose={() => setOpen(false)}
          onConfirm={log}
        >
          <input
            className="input text-center"
            aria-label="Amount paid"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(toINRInput(e.target.value))}
          />
          <p className="mt-2.5 mb-3">Usually {formatINR(amount)}.</p>
          <label className="field">
            <span className="field-label">Paid on</span>
            <input
              className="input"
              type="date"
              value={date}
              max={todayInIndia()}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          {accounts.length > 0 && (
            <Choice
              label="Paid from"
              value={from || null}
              options={accounts.map((a) => ({
                id: a.id,
                label: a.mine ? a.name : `${a.name} (${a.owner_name})`,
              }))}
              onChange={setFrom}
            />
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
