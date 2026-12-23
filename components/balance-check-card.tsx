"use client";

import { useState } from "react";
import { IconScale } from "@tabler/icons-react";
import BalanceCheckSheet from "@/components/balance-check-sheet";

/** The dashboard's prompt to run a balance check, shown when the last one is
 *  a week old or there has never been one. */
export default function BalanceCheckCard({ daysSince }: { daysSince: number | null }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="card p-3.5 mb-2.5 flex items-center gap-2.5 w-full text-left"
        onClick={() => setOpen(true)}
      >
        <div
          className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
          style={{ background: "rgba(74,122,94,0.10)", color: "var(--green)" }}
        >
          <IconScale size={16} />
        </div>
        <div className="min-w-0">
          <div className="text-[12px] font-semibold t-primary">
            {daysSince === null ? "Set your starting balance" : "Time for a balance check"}
          </div>
          <div className="text-[11px] font-semibold t-tertiary mt-0.5">
            {daysSince === null
              ? "One number, and the app can start catching what goes unrecorded"
              : `Last checked ${daysSince} days ago`}
          </div>
        </div>
      </button>
      {open && <BalanceCheckSheet onClose={() => setOpen(false)} />}
    </>
  );
}
