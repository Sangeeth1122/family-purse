"use client";

import { useState } from "react";
import { IconScale } from "@tabler/icons-react";
import { formatINR } from "@/lib/format";
import BalanceCheckSheet from "@/components/balance-check-sheet";

/**
 * The dashboard's balance check. It is always on the screen, never only when
 * one is due: after answering, this is where the person comes back to see what
 * they said their balance was and when. A card that disappears the moment it
 * is used leaves no trace that anything happened.
 */
export default function BalanceCheckCard({
  lastAmount,
  lastOn,
  daysSince,
}: {
  lastAmount: number | null;
  lastOn: string | null;
  daysSince: number | null;
}) {
  const [open, setOpen] = useState(false);
  const due = daysSince === null || daysSince >= 7;

  const title =
    daysSince === null
      ? "Set your starting balance"
      : due
        ? "Time for a balance check"
        : "Balance check";

  const sub =
    daysSince === null
      ? "One number from your bank app"
      : `${formatINR(lastAmount ?? 0)} ${daysSince === 0 ? "today" : `on ${shortDate(lastOn ?? "")}`}`;

  return (
    <>
      <button
        type="button"
        className="card p-3.5 mb-2.5 flex items-center justify-between gap-2.5 w-full text-left"
        onClick={() => setOpen(true)}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
            style={{ background: "rgba(74,122,94,0.10)", color: "var(--green)" }}
          >
            <IconScale size={16} />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold t-primary">{title}</div>
            <div className="text-[12.5px] font-semibold t-tertiary mt-0.5 truncate">{sub}</div>
          </div>
        </div>
        <span className="chip shrink-0">{due ? "Check" : "Check again"}</span>
      </button>
      {open && <BalanceCheckSheet onClose={() => setOpen(false)} />}
    </>
  );
}

/** "2026-12-23" → "23 Dec". */
function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
