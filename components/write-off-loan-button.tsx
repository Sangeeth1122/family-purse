"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatINR } from "@/lib/format";
import ConfirmDialog from "@/components/confirm-dialog";
import { useRpc } from "@/components/use-rpc";

/** Ends a loan whose remaining money is not going to change hands. */
export default function WriteOffLoanButton({ loanId, left, taken }: { loanId: string; left: number; taken: boolean }) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("");
  return (
    <>
      <button type="button" className="btn btn-secondary w-full" onClick={() => setOpen(true)}>
        Write off the rest
      </button>
      {open && (
        <ConfirmDialog
          title={`Write off ${formatINR(left)}?`}
          action="Write off"
          danger
          busy={busy}
          error={error}
          onClose={() => setOpen(false)}
          onConfirm={async () => {
            if (!why.trim()) return setError("Add a short reason.");
            if (!(await call("fp_write_off_loan", { p_loan_id: loanId, p_remark: why }))) return;
            setOpen(false);
            router.refresh();
          }}
        >
          <p className="mb-3">
            {taken ? "You no longer have to pay it back." : "It is not coming back to you."} The loan closes.
          </p>
          <input
            className="input"
            aria-label="Reason"
            placeholder="Reason"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            maxLength={120}
          />
        </ConfirmDialog>
      )}
    </>
  );
}
