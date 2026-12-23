"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { todayInIndia, parseINR, toINRInput } from "@/lib/format";
import { LOAN_STYLES } from "@/lib/loans";
import type { AccountItem, LoanItem, LoanStyle } from "@/lib/types";
import FormPage from "@/components/form-page";
import { Choice, Toggle } from "@/components/ui";
import { useRpc } from "@/components/use-rpc";

const STYLE_HINT: Record<LoanStyle, string> = {
  emi: "A fixed amount every month. Each payment is split into interest and the loan itself.",
  interest_only: "You pay interest along the way and return the full amount at the end.",
  informal: "No interest and no fixed dates, like money from family. Pay any amount, any time.",
};

export default function LoanForm({
  loan,
  members,
  accounts,
}: {
  loan?: LoanItem;
  members: { id: string; name: string }[];
  accounts: AccountItem[];
}) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [direction, setDirection] = useState<"taken" | "given">(loan?.direction ?? "taken");
  const [who, setWho] = useState(loan?.counterparty_user_id ?? "");
  const [name, setName] = useState(loan?.counterparty_name ?? "");
  const [amount, setAmount] = useState("");
  const [style, setStyle] = useState<LoanStyle>(loan?.style ?? "emi");
  const [rate, setRate] = useState(loan?.interest_rate != null ? String(loan.interest_rate) : "");
  const [emi, setEmi] = useState(loan?.emi_amount ? String(loan.emi_amount) : "");
  const [emiDay, setEmiDay] = useState(loan?.emi_day ? String(loan.emi_day) : "");
  const [start, setStart] = useState(loan?.start_date ?? todayInIndia());
  const [due, setDue] = useState(loan?.due_date ?? "");
  const [note, setNote] = useState(loan?.note ?? "");
  const [money, setMoney] = useState(true);
  const [account, setAccount] = useState("");
  const back = loan ? `/app/loans/${loan.id}` : "/app/loans";

  async function save() {
    if (!loan && !(parseINR(amount) > 0)) return setError("Enter the loan amount.");
    if (!who && !name.trim()) return setError("Say who the loan is with.");
    const terms = {
      style,
      interest_rate: style === "informal" ? null : rate || null,
      emi_amount: style === "emi" && emi ? parseINR(emi) : null,
      emi_day: style === "emi" ? emiDay || null : null,
      start_date: start,
      due_date: due || null,
      note,
    };
    const res = loan
      ? await call<{ id: string }>("fp_update_loan", {
          p_id: loan.id,
          p_payload: { ...terms, ...(who ? {} : { counterparty_name: name }) },
        })
      : await call<{ id: string }>("fp_create_loan", {
          p_payload: {
            ...terms,
            direction,
            counterparty_user_id: who || null,
            counterparty_name: who ? null : name,
            principal_amount: parseINR(amount),
            record_money: money,
            account_id: money ? account || null : null,
          },
        });
    if (!res) return;
    router.push(`/app/loans/${res.data.id}`);
    router.refresh();
  }

  return (
    <FormPage
      title={loan ? "Edit loan" : "Add loan"}
      back={back}
      submit={loan ? "Save changes" : "Add loan"}
      busy={busy}
      error={error}
      onSubmit={save}
    >
      {!loan && (
        <Choice
          label="Which way"
          value={direction}
          options={[
            { id: "taken", label: "I borrowed" },
            { id: "given", label: "I lent" },
          ]}
          onChange={setDirection}
        />
      )}
      {!loan && members.length > 0 && (
        <Choice
          label="With"
          value={who || "other"}
          options={[{ id: "other", label: "Someone else" }, ...members.map((m) => ({ id: m.id, label: m.name }))]}
          onChange={(v) => setWho(v === "other" ? "" : v)}
        />
      )}
      {!who && (
        <label className="field">
          <span className="field-label">Name</span>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. SBI home loan, Appa"
            maxLength={60}
          />
        </label>
      )}
      {!loan && (
        <label className="field">
          <span className="field-label">Loan amount</span>
          <input
            className="input"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(toINRInput(e.target.value))}
            placeholder="0"
          />
          <span className="field-hint block">
            For a loan already running, enter what is left today and switch off the last option below.
          </span>
        </label>
      )}
      <Choice label="How it is paid back" value={style} options={LOAN_STYLES} onChange={setStyle} hint={STYLE_HINT[style]} />
      {style !== "informal" && (
        <label className="field">
          <span className="field-label">Interest, % a year</span>
          <input
            className="input"
            inputMode="decimal"
            value={rate}
            onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="e.g. 8.5"
          />
        </label>
      )}
      {style === "emi" && (
        <div className="date-row">
          <label className="field">
            <span className="field-label">EMI</span>
            <input
              className="input"
              inputMode="decimal"
              value={emi}
              onChange={(e) => setEmi(toINRInput(e.target.value))}
              placeholder="0"
            />
          </label>
          <label className="field">
            <span className="field-label">On day</span>
            <input
              className="input"
              inputMode="numeric"
              value={emiDay}
              onChange={(e) => setEmiDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
              placeholder="e.g. 5"
            />
          </label>
        </div>
      )}
      <div className="date-row">
        <label className="field">
          <span className="field-label">Started</span>
          <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">Ends (optional)</span>
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      <label className="field">
        <span className="field-label">Note (optional)</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      </label>
      {!loan && (
        <div className="mb-3">
          <Toggle
            label={direction === "taken" ? "Money came to me now" : "Money left me now"}
            hint="Adds the money movement to your entries. Switch off for an old loan."
            on={money}
            onChange={setMoney}
          />
          {money && accounts.length > 0 && (
            <label className="field">
              <span className="field-label">{direction === "taken" ? "Into" : "From"} account (optional)</span>
              <select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">Not tracked</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </FormPage>
  );
}
