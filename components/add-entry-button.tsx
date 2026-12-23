"use client";

import { useState } from "react";
import AddTransactionSheet, { type PaymentPrefill } from "@/components/add-transaction-sheet";

/** Opens the add-entry sheet already pointed at one thing. */
export default function AddEntryButton({
  prefill,
  children,
  className = "btn btn-primary w-full",
}: {
  prefill: PaymentPrefill;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && <AddTransactionSheet prefill={prefill} onClose={() => setOpen(false)} />}
    </>
  );
}
