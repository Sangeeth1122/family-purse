"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconCheck, IconX } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatINR, localToday, parseINR, toINRInput } from "@/lib/format";
import { useEsc } from "@/components/use-esc";

type CheckResult = {
  first: boolean;
  /** A second check on the same day replaces that day's figure. */
  replaced?: boolean;
  amount: number;
  checked_on: string;
  previous_amount?: number;
  previous_on?: string;
  recorded_net?: number;
  gap?: number;
};

/** "2026-12-23" → "23 Dec". */
function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** A signed amount, so "went up" and "went down" are never ambiguous. */
function signed(n: number): string {
  return `${n < 0 ? "−" : "+"}${formatINR(Math.abs(n))}`;
}

/**
 * The weekly balance check. One question — what do your accounts actually add
 * up to — and the app says how much of the change since last time it cannot
 * account for. That gap is the bank-balance shock, measured instead of felt.
 *
 * Nothing here calls router.refresh() until the sheet closes. Refreshing while
 * it is open re-renders the dashboard underneath, which used to unmount this
 * sheet mid-answer and leave the person staring at the home screen with no
 * idea whether anything had been saved.
 */
export default function BalanceCheckSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const today = localToday();
  const [amount, setAmount] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [logged, setLogged] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function finish() {
    router.refresh();
    onClose();
  }

  useEsc(true, finish);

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
    if (!data) {
      setError("The check was not saved. Try again in a moment.");
      return;
    }
    setResult(data as CheckResult);
  }

  async function logGap(purse: "personal" | "family") {
    if (!result?.gap) return;
    const value = Math.abs(result.gap);
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error: err } = await supabase.rpc("fp_log_untracked_spend", {
      p_amount: value,
      p_date: today,
      p_purse: purse,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setLogged(value);
  }

  const gap = result?.gap ?? 0;
  const moved =
    result && !result.first ? result.amount - (result.previous_amount ?? 0) : 0;

  return (
    <div
      className="sheet-overlay"
      onClick={finish}
      role="dialog"
      aria-modal="true"
      aria-labelledby="balance-check-title"
    >
      <div className="sheet sheet-sticky-action" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        <div className="sheet-head">
          <h2 id="balance-check-title">Balance check</h2>
          <button type="button" className="close-btn" aria-label="Close" onClick={finish}>
            <IconX size={16} />
          </button>
        </div>

        {/* ---------- Asking ---------- */}
        {!result && (
          <form onSubmit={submit} className="pb-2">
            <p className="text-[14px] font-semibold t-secondary leading-relaxed mb-4">
              Open your bank app and add up what you actually have, across every
              account and any cash. Answering changes none of your entries — it
              only measures how much has gone unrecorded. Enter today&apos;s spends
              first; anything you add afterwards is taken off from here.
            </p>

            <div className="amt-field">
              <span className="curr">₹</span>
              <input
                className="amt-input"
                aria-label="What your accounts add up to"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(toINRInput(e.target.value))}
                placeholder="0"
                autoFocus
              />
            </div>

            {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}

            <div className="sheet-actions">
            <button type="submit" className="btn btn-primary w-full" disabled={busy}>
              {busy ? "Checking…" : "Check"}
            </button>
            </div>
          </form>
        )}

        {/* ---------- The first check: a starting point ---------- */}
        {result?.first && (
          <div className="pb-2">
            <div className="card p-4 mb-3">
              <div className="text-[13.5px] font-semibold t-secondary mb-1.5">
                {result.replaced ? "Starting point updated" : "Starting point saved"}
              </div>
              <div className="text-[28px] font-semibold num">{formatINR(result.amount)}</div>
              <div className="text-[12.5px] font-semibold t-tertiary mt-1.5">
                As of {shortDate(result.checked_on)}
              </div>
            </div>
            <p className="text-[14px] font-semibold t-secondary leading-relaxed mb-4">
              There was nothing to compare this with yet, so there is no gap to show.
              Keep recording your spends as usual and check again in a week. The app
              will then show how much of the change in your balance your entries
              explain, and how much they don&apos;t.
            </p>
            <button type="button" className="btn btn-primary w-full" onClick={finish}>
              Done
            </button>
          </div>
        )}

        {/* ---------- A real comparison ---------- */}
        {result && !result.first && (
          <div className="pb-2">
            <div className="card p-4 mb-3">
              <div className="text-[13.5px] font-semibold t-secondary mb-1.5">
                {gap < 0
                  ? "Spending you haven't recorded"
                  : gap > 0
                    ? "Money coming in you haven't recorded"
                    : "Everything adds up"}
              </div>
              <div className={`text-[28px] font-semibold num ${gap < 0 ? "t-red" : ""}`}>
                {gap === 0 ? formatINR(0) : formatINR(Math.abs(gap))}
              </div>
            </div>

            <div className="card p-4 mb-3">
              <div className="text-[13.5px] font-semibold t-secondary mb-2.5">
                How that was worked out
              </div>
              <Line k={`Balance on ${shortDate(result.previous_on ?? "")}`} v={formatINR(result.previous_amount ?? 0)} />
              <Line k={`Balance today`} v={formatINR(result.amount)} />
              <Line k="So your balance moved by" v={signed(moved)} strong />
              <Line k="Your entries account for" v={signed(result.recorded_net ?? 0)} />
              <Line k="Difference" v={signed(gap)} strong />
            </div>

            {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}

            {logged !== null ? (
              <>
                <div className="card p-4 mb-3 flex items-center gap-2.5">
                  <div
                    className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                    style={{ background: "rgba(74,122,94,0.10)", color: "var(--green)" }}
                  >
                    <IconCheck size={16} />
                  </div>
                  <div className="text-[14px] font-semibold leading-relaxed">
                    {formatINR(logged)} recorded as Untracked Spending, dated today.
                  </div>
                </div>
                <button type="button" className="btn btn-primary w-full" onClick={finish}>
                  Done
                </button>
              </>
            ) : gap < 0 ? (
              <>
                <p className="text-[14px] font-semibold t-secondary leading-relaxed mb-3">
                  Record it as untracked spending to keep your totals honest, or close
                  this and go back through the week to find it.
                </p>
                <div className="flex gap-2 mb-2">
                  <button
                    type="button"
                    className="btn btn-primary flex-1"
                    disabled={busy}
                    onClick={() => logGap("personal")}
                  >
                    {busy ? "…" : "Record as personal"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary flex-1"
                    disabled={busy}
                    onClick={() => logGap("family")}
                  >
                    {busy ? "…" : "Record as family"}
                  </button>
                </div>
                <button type="button" className="btn btn-secondary w-full" onClick={finish}>
                  I&apos;ll find it
                </button>
              </>
            ) : (
              <>
                <p className="text-[14px] font-semibold t-secondary leading-relaxed mb-3">
                  {gap > 0
                    ? "Money arrived that was never entered — a payment, a refund or a transfer. Worth finding, so your income is right."
                    : "Every rupee that moved is accounted for. Nothing to do."}
                </p>
                <button type="button" className="btn btn-primary w-full" onClick={finish}>
                  Done
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <span className={`text-[13.5px] ${strong ? "font-bold t-primary" : "font-semibold t-secondary"}`}>
        {k}
      </span>
      <span className={`text-[14px] num ${strong ? "font-bold" : "font-semibold t-secondary"}`}>
        {v}
      </span>
    </div>
  );
}
