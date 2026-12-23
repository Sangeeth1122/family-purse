"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconX } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatINR, parseINR, toINRInput } from "@/lib/format";
import { useEsc } from "@/components/use-esc";

type CheckResult = {
  first: boolean;
  amount: number;
  checked_on: string;
  previous_amount?: number;
  previous_on?: string;
  recorded_net?: number;
  gap?: number;
};

/**
 * The weekly balance check. One question — what do your accounts actually add
 * up to — and the app says how much of the change since last time it cannot
 * account for. That gap is the bank-balance shock, measured instead of felt.
 */
export default function BalanceCheckSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [amount, setAmount] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEsc(true, onClose);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const value = parseINR(amount);
    if (!(value >= 0)) {
      setError("Enter what your accounts add up to.");
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const { data, error: err } = await supabase.rpc("fp_record_balance_check", {
      p_amount: value,
      p_checked_on: today,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setResult(data as CheckResult);
    router.refresh();
  }

  async function logGap(purse: "personal" | "family") {
    if (!result?.gap) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error: err } = await supabase.rpc("fp_log_untracked_spend", {
      p_amount: Math.abs(result.gap),
      p_date: today,
      p_purse: purse,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    router.refresh();
    onClose();
  }

  const gap = result?.gap ?? 0;

  return (
    <div
      className="sheet-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="balance-check-title"
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        <div className="sheet-head">
          <h2 id="balance-check-title">Balance check</h2>
          <button type="button" className="close-btn" aria-label="Close" onClick={onClose}>
            <IconX size={16} />
          </button>
        </div>

        {!result ? (
          <form onSubmit={submit} className="pb-2">
            <p className="text-[12.5px] font-semibold t-secondary leading-relaxed mb-4">
              Open your bank app and add up what you actually have, across every
              account and cash. Nothing is changed by answering — this only
              measures how much has gone unrecorded.
            </p>

            <div className="amt-field">
              <span className="curr">₹</span>
              <input
                className="amt-input expense"
                aria-label="What your accounts add up to"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(toINRInput(e.target.value))}
                placeholder="0"
                autoFocus
              />
            </div>

            {error && <p className="text-[12.5px] font-semibold t-red mb-3">{error}</p>}

            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy ? "Checking…" : "Check"}
            </button>
          </form>
        ) : result.first ? (
          <div className="pb-2">
            <p className="text-[13px] font-semibold leading-relaxed mb-4">
              Saved as your starting point: {formatINR(result.amount)}. Next time you
              check, the app can tell you how much went unrecorded in between.
            </p>
            <button type="button" className="btn-primary w-full" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <div className="pb-2">
            <div className="card p-4 mb-3">
              <div className="text-[12px] font-semibold t-secondary mb-1.5">
                {gap < 0
                  ? "Spending you haven't recorded"
                  : gap > 0
                    ? "Money you haven't recorded"
                    : "Everything adds up"}
              </div>
              <div className={`text-[26px] font-semibold num ${gap < 0 ? "t-red" : ""}`}>
                {formatINR(Math.abs(gap))}
              </div>
              <div className="text-[11px] font-semibold t-tertiary mt-2 leading-relaxed">
                Since {result.previous_on}, your balance moved by{" "}
                {formatINR(result.amount - (result.previous_amount ?? 0))} and your
                entries account for {formatINR(result.recorded_net ?? 0)}.
              </div>
            </div>

            {error && <p className="text-[12.5px] font-semibold t-red mb-3">{error}</p>}

            {gap < 0 ? (
              <>
                <p className="text-[12.5px] font-semibold t-secondary leading-relaxed mb-3">
                  Log it as untracked spending to keep your totals honest, or close this
                  and go back through the week.
                </p>
                <div className="flex gap-2 mb-2">
                  <button
                    type="button"
                    className="btn-primary flex-1"
                    disabled={busy}
                    onClick={() => logGap("personal")}
                  >
                    Log as personal
                  </button>
                  <button
                    type="button"
                    className="btn-secondary flex-1"
                    disabled={busy}
                    onClick={() => logGap("family")}
                  >
                    Log as family
                  </button>
                </div>
                <button type="button" className="btn-secondary w-full" onClick={onClose}>
                  I&apos;ll find it
                </button>
              </>
            ) : (
              <button type="button" className="btn-primary w-full" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
