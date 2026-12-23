"use client";

import { useState } from "react";
import EntryForm, { type PaymentPrefill } from "@/components/entry-form";

/** Opens the add-entry form already pointed at one thing. */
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
      {open && <EntryForm prefill={prefill} onClose={() => setOpen(false)} />}
    </>
  );
}
