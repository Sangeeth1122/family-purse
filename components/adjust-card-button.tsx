"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatINR, parseINR, toINRInput } from "@/lib/format";
import ConfirmDialog from "@/components/confirm-dialog";
import { useRpc } from "@/components/use-rpc";

/** Makes the card agree with its statement, with one line for the difference. */
export default function AdjustCardButton({ cardId, owed }: { cardId: string; owed: number }) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const diff = parseINR(value) - owed;

  return (
    <>
      <button type="button" className="btn btn-secondary w-full" onClick={() => setOpen(true)}>
        Match statement
      </button>
      {open && (
        <ConfirmDialog
          title="What does the statement say you owe?"
          action="Adjust"
          busy={busy}
          error={error}
          onClose={() => setOpen(false)}
          onConfirm={async () => {
            if (!value) {
              setError("Enter the amount on the statement.");
              return;
            }
            if (await call("fp_adjust_card", { p_id: cardId, p_outstanding: parseINR(value) })) {
              setOpen(false);
              setValue("");
              router.refresh();
            }
          }}
        >
          <input
            className="input text-center"
            aria-label="Amount on the statement"
            inputMode="decimal"
            placeholder={String(Math.round(owed))}
            value={value}
            onChange={(e) => setValue(toINRInput(e.target.value))}
            autoFocus
          />
          <p className="mt-3">
            {!value || diff === 0
              ? `Your entries say ${formatINR(owed)}.`
              : diff > 0
                ? `Adds one line for ${formatINR(diff)} of spending that was not entered.`
                : `Takes ${formatINR(-diff)} off with one line.`}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
