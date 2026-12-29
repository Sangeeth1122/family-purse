"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconCheck } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatINR, formatDayMonth, parseINR, toINRInput } from "@/lib/format";
import Screen from "@/components/screen";
import type { AccountItem, LastCheck } from "@/lib/types";

/** A signed amount, so "more" and "less" are never confused. */
function signed(n: number): string {
  return `${n < 0 ? "−" : n > 0 ? "+" : ""}${formatINR(Math.abs(n))}`;
}

/**
 * The weekly balance check: what is really in the bank, and in the wallet.
 * The counted figures become the balances, and whatever the entries cannot
 * explain is shown as a gap that can be found or recorded later.
 *
 * Nothing here calls router.refresh() until it closes, so the screen underneath
 * cannot re-render this one away mid-answer.
 */
export default function BalanceCheck({ onClose, review }: { onClose: () => void; review?: boolean }) {
  const router = useRouter();
  const [accounts, setAccounts] = useState<AccountItem[] | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [result, setResult] = useState<LastCheck | null>(null);
  const [logged, setLogged] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();
    Promise.all([supabase.rpc("fp_list_accounts"), supabase.rpc("fp_last_check")]).then(([a, c]) => {
      if (!alive) return;
      if (a.error || c.error) {
        setError("Could not load your accounts. Close this and try again.");
        return;
      }
      setAccounts(((a.data ?? []) as AccountItem[]).filter((x) => x.mine && x.status === "active"));
      const last = c.data as LastCheck | null;
      // Coming back to an unexplained gap shows that answer, not a blank form.
      if (review && last && !last.logged && (last.gap ?? 0) < 0) setResult(last);
    });
    return () => {
      alive = false;
    };
  }, [review]);

  function finish() {
    router.refresh();
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const counts: Record<string, number> = {};
    for (const a of accounts ?? []) {
      const raw = (typed[a.id] ?? "").trim();
      if (!raw) return setError(`Enter what is in ${a.name}. Type 0 if it is empty.`);
      counts[a.id] = parseINR(raw);
    }
    setBusy(true);
    const { data, error: err } = await createClient().rpc("fp_check_balances", { p_counts: counts });
    setBusy(false);
    if (err || !data) return setError(err?.message ?? "The check was not saved. Try again in a moment.");
    setResult(data as LastCheck);
  }

  async function logGap(purse: "personal" | "family") {
    setBusy(true);
    setError(null);
    const { data, error: err } = await createClient().rpc("fp_log_gap", { p_purse: purse });
    setBusy(false);
    if (err) return setError(err.message);
    setLogged((data as { amount: number }).amount);
  }

  const gap = result?.gap ?? null;

  return (
    <Screen title="Balance check" onClose={finish}>
      {/* ---------- Asking ---------- */}
      {!result && (
        <form onSubmit={submit} className="pb-2">
          <p className="text-[14px] font-semibold t-secondary leading-relaxed mb-4">
            Look at your bank app and count your wallet. Enter today&apos;s spends first;
            anything you add dated today after this is taken off these figures.
          </p>
          {!accounts && !error && <p className="text-[14px] font-semibold t-tertiary mb-3">Loading…</p>}
          {accounts?.map((a, i) => (
            <label key={a.id} className="field">
              <span className="field-label">
                {a.type === "cash" ? `Counted: ${a.name}` : `In ${a.name} now`}
              </span>
              <input
                className="input num"
                inputMode="decimal"
                value={typed[a.id] ?? ""}
                onChange={(e) => setTyped((t) => ({ ...t, [a.id]: toINRInput(e.target.value) }))}
                placeholder="₹0"
                autoFocus={i === 0}
              />
            </label>
          ))}
          {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}
          <div className="screen-actions">
            <button type="submit" className="btn btn-primary w-full" disabled={busy || !accounts}>
              {busy ? "Checking…" : "Check"}
            </button>
          </div>
        </form>
      )}

      {/* ---------- The answer ---------- */}
      {result && (
        <div className="pb-2">
          <div className="card p-4 mb-3">
            <div className="text-[13.5px] font-semibold t-secondary mb-1.5">
              {gap === null
                ? "Starting point saved"
                : gap < 0
                  ? "Spending you haven't recorded"
                  : gap > 0
                    ? "Money coming in you haven't recorded"
                    : "Everything adds up"}
            </div>
            <div className={`text-[28px] font-semibold num ${gap !== null && gap < 0 ? "t-red" : ""}`}>
              {formatINR(gap === null ? result.amount : Math.abs(gap))}
            </div>
            <div className="text-[12.5px] font-semibold t-tertiary mt-1.5">
              Counted {formatDayMonth(result.checked_on)}
              {result.previous_on ? `, last before that ${formatDayMonth(result.previous_on)}` : ""}
            </div>
          </div>

          <div className="card p-4 mb-3">
            {result.lines.map((l) => (
              <div key={l.account_id} className="py-1.5">
                <div className="flex justify-between gap-3 text-[14px] font-bold">
                  <span>{l.name}</span>
                  <span className="num">{formatINR(l.actual)}</span>
                </div>
                {l.expected !== null && (
                  <div className="flex justify-between gap-3 text-[12.5px] font-semibold t-secondary">
                    <span>Your entries say {formatINR(l.expected)}</span>
                    <span className="num">{signed(l.gap ?? 0)}</span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}

          {logged !== null ? (
            <>
              <div className="card p-4 mb-3 flex items-center gap-2.5">
                <IconCheck size={16} />
                <div className="text-[14px] font-semibold leading-relaxed">
                  {formatINR(logged)} recorded as Untracked Spending.
                </div>
              </div>
              <button type="button" className="btn btn-primary w-full" onClick={finish}>
                Done
              </button>
            </>
          ) : gap !== null && gap < 0 && !result.logged ? (
            <>
              <p className="text-[14px] font-semibold t-secondary leading-relaxed mb-3">
                Record it as untracked spending, or find it: add each missed spend with the date
                you made it, and this gap shrinks. You can come back to it from Home.
              </p>
              <div className="flex gap-2 mb-2">
                <button type="button" className="btn btn-primary flex-1" disabled={busy} onClick={() => logGap("personal")}>
                  Record as personal
                </button>
                <button type="button" className="btn btn-secondary flex-1" disabled={busy} onClick={() => logGap("family")}>
                  Record as family
                </button>
              </div>
              <button type="button" className="btn btn-secondary w-full" onClick={finish}>
                I&apos;ll find it
              </button>
            </>
          ) : (
            <>
              <p className="text-[14px] font-semibold t-secondary leading-relaxed mb-3">
                {gap === null
                  ? "These are your balances now. Record spends as usual and check again in a week."
                  : gap > 0
                    ? "Money arrived that was never entered. Worth finding, so your income is right."
                    : "Nothing to do."}
              </p>
              <button type="button" className="btn btn-primary w-full" onClick={finish}>
                Done
              </button>
            </>
          )}
        </div>
      )}
    </Screen>
  );
}
