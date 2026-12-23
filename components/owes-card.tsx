"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatINR } from "@/lib/format";
import type { HomeData } from "@/lib/types";
import ConfirmDialog from "@/components/confirm-dialog";
import { useRpc } from "@/components/use-rpc";

/** The running line between two people, for families that switched it on. */
export default function OwesCard({ owes }: { owes: HomeData["owes"] }) {
  const router = useRouter();
  const { busy, error, call } = useRpc();
  const [clearing, setClearing] = useState<HomeData["owes"][number] | null>(null);
  if (owes.length === 0) return null;

  return (
    <div className="card px-4 py-3.5 mb-2.5">
      {owes.map((o) => (
        <div key={o.user_id} className="flex items-center justify-between gap-3 py-0.5">
          <span className="text-[14px] font-semibold">
            {o.amount === 0
              ? `You and ${o.name} are even`
              : o.amount > 0
                ? `${o.name} owes you ${formatINR(o.amount)}`
                : `You owe ${o.name} ${formatINR(-o.amount)}`}
          </span>
          {o.amount !== 0 && (
            <button type="button" className="chip shrink-0" onClick={() => setClearing(o)}>
              Clear
            </button>
          )}
        </div>
      ))}
      {clearing && (
        <ConfirmDialog
          title="Clear this to zero?"
          action="Clear"
          busy={busy}
          error={error}
          onClose={() => setClearing(null)}
          onConfirm={async () => {
            if (await call("fp_clear_owes", { p_other: clearing.user_id })) {
              setClearing(null);
              router.refresh();
            }
          }}
        >
          The line between you and {clearing.name} starts again from zero, for both of you. No entries change.
        </ConfirmDialog>
      )}
    </div>
  );
}
