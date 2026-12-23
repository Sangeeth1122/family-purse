"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatINR, todayInIndia, parseINR, toINRInput } from "@/lib/format";
import ConfirmDialog from "@/components/confirm-dialog";
import { useRpc } from "@/components/use-rpc";

/**
 * Confirms a recurring bill as a spend. The amount is already filled in, and
 * can be changed for the bills that differ a little each month.
 */
export default function LogBillButton({ billId, amount }: { billId: string; amount: number }) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(amount));

  async function log() {
    if (!(parseINR(value) > 0)) return setError("Enter the amount.");
    const ok = await call("fp_log_recurring_bill", {
      p_bill_id: billId,
      p_date: todayInIndia(),
      p_amount: parseINR(value),
    });
    if (!ok) return;
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button type="button" className="chip shrink-0" onClick={() => setOpen(true)}>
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
          <p className="mt-2.5">Usually {formatINR(amount)}. Recorded with today&apos;s date.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
