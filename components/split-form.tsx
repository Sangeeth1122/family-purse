"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatINR, parseINR, toINRInput } from "@/lib/format";
import type { EntryOptions, Transaction } from "@/lib/types";
import { useRpc } from "@/components/use-rpc";

/** Moves part of an entry somewhere else, for the one bill that was really
 *  two things. The rest stays as it is, and it can be split again. */
export default function SplitForm({ txn, isSpend }: { txn: Transaction; isSpend: boolean }) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [options, setOptions] = useState<EntryOptions | null>(null);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState(txn.category_id ?? "");
  const [home, setHome] = useState(
    txn.scope_type === "project"
      ? `project:${txn.scope_id}`
      : txn.budget_id
        ? `budget:${txn.budget_id}`
        : (txn.purse ?? ""),
  );
  const part = parseINR(amount);

  async function open() {
    const res = await call<EntryOptions>("fp_entry_options");
    if (res) setOptions(res.data);
  }

  async function save() {
    if (!(part > 0 && part < txn.amount)) return setError(`Enter less than ${formatINR(txn.amount)}.`);
    const [kind, id] = home.split(":");
    const ok = await call("fp_split_transaction", {
      p_id: txn.id,
      p_parts: [
        {
          amount: part,
          ...(isSpend ? { category_id: category || null } : {}),
          scope_type: kind === "project" ? "project" : "personal",
          scope_id: kind === "project" ? id : null,
          budget_id: kind === "budget" ? id : null,
          purse: isSpend && (kind === "family" || kind === "personal") ? kind : null,
        },
      ],
    });
    if (!ok) return;
    setOptions(null);
    setAmount("");
    router.refresh();
  }

  if (!options)
    return (
      <div className="px-5 mt-5">
        <button type="button" className="btn btn-secondary w-full" disabled={busy} onClick={open}>
          {busy ? "…" : "Split this entry"}
        </button>
        {error && <p className="text-[14px] font-semibold t-red mt-2">{error}</p>}
      </div>
    );

  return (
    <div className="card mx-5 mt-5 p-4">
      <div className="text-[15px] font-bold mb-3">Move part of it</div>
      <label className="field">
        <span className="field-label">How much</span>
        <input
          className="input"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(toINRInput(e.target.value))}
          placeholder="0"
        />
        <span className="field-hint block">
          {part > 0 && part < txn.amount
            ? `${formatINR(txn.amount - part)} stays in this entry.`
            : `Out of ${formatINR(txn.amount)}.`}
        </span>
      </label>
      {isSpend && (
        <label className="field">
          <span className="field-label">Category</span>
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {options.categories
              .filter((c) => (c.active && !c.system) || c.id === txn.category_id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="field-label">Belongs to</span>
        <select className="input" value={home} onChange={(e) => setHome(e.target.value)}>
          {isSpend ? (
            <>
              <option value="family">Family spending</option>
              <option value="personal">Personal spending</option>
            </>
          ) : (
            <option value="">Everyday income</option>
          )}
          {options.projects.map((p) => (
            <option key={p.id} value={`project:${p.id}`}>
              Project: {p.name}
            </option>
          ))}
          {isSpend &&
            options.budgets.map((b) => (
              <option key={b.id} value={`budget:${b.id}`}>
                Budget: {b.name}
              </option>
            ))}
        </select>
      </label>
      {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}
      <div className="flex gap-2.5">
        <button type="button" className="btn btn-secondary flex-1" onClick={() => setOptions(null)}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary flex-1" disabled={busy} onClick={save}>
          {busy ? "…" : "Move it"}
        </button>
      </div>
    </div>
  );
}
