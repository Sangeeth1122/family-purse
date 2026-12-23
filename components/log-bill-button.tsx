"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { localToday } from "@/lib/format";

/**
 * Confirms a recurring bill as a spend. One tap: the amount, category and
 * spend type are already on the bill, which is the whole point — rent is the
 * same number every month and typing it out again is what stops it being
 * entered at all.
 */
export default function LogBillButton({
  billId,
  label = "Log it",
}: {
  billId: string;
  label?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function log() {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error: err } = await supabase.rpc("fp_log_recurring_bill", {
      p_bill_id: billId,
      p_date: localToday(),
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    router.refresh();
  }

  return (
    <div className="shrink-0 text-right">
      <button type="button" className="chip" onClick={log} disabled={busy}>
        {busy ? "…" : label}
      </button>
      {error && <p className="text-[12.5px] font-semibold t-red mt-1">{error}</p>}
    </div>
  );
}
