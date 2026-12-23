"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { budgetResult } from "@/lib/budget-result";
import { formatINR } from "@/lib/format";
import ConfirmDialog from "@/components/confirm-dialog";
import { useRpc } from "@/components/use-rpc";

/** Finishes a budget and keeps its result as a record. */
export default function CloseBudgetButton({
  budgetId,
  spent,
  total,
  early = false,
}: {
  budgetId: string;
  spent: number;
  total: number;
  /** Its dates are not over yet, so closing is possible but not suggested. */
  early?: boolean;
}) {
  const router = useRouter();
  const { busy, error, call } = useRpc();
  const [open, setOpen] = useState(false);
  const left = total - spent;
  return (
    <>
      <button type="button" className={`btn ${early ? "btn-secondary" : "btn-primary"} w-full`} onClick={() => setOpen(true)}>
        Close budget
      </button>
      {open && (
        <ConfirmDialog
          title="Close this budget?"
          action="Close"
          busy={busy}
          error={error}
          onClose={() => setOpen(false)}
          onConfirm={async () => {
            if (!(await call("fp_close_budget", { p_budget_id: budgetId, p_close: true }))) return;
            setOpen(false);
            router.refresh();
          }}
        >
          <p>
            Result: <b>{budgetResult(spent, total).label}</b>, {formatINR(spent)} of {formatINR(total)},{" "}
            {left < 0 ? `${formatINR(-left)} over` : `${formatINR(left)} not used`}.
          </p>
          <p className="mt-2">It is kept as a finished record. You can reopen it.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
