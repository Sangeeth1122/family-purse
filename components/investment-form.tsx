"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseINR, toINRInput } from "@/lib/format";
import { INVESTMENT_KINDS } from "@/lib/investments";
import type { InvestmentItem, InvestmentKind } from "@/lib/types";
import FormPage from "@/components/form-page";
import { Choice } from "@/components/ui";
import { useRpc } from "@/components/use-rpc";

export default function InvestmentForm({ item }: { item?: InvestmentItem }) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [name, setName] = useState(item?.name ?? "");
  const [kind, setKind] = useState<InvestmentKind>(item?.kind ?? "sip");
  const [shared, setShared] = useState(item?.shared ?? true);
  const [monthly, setMonthly] = useState(item?.monthly_amount ? String(item.monthly_amount) : "");
  const [day, setDay] = useState(item?.due_day ? String(item.due_day) : "");
  const [maturity, setMaturity] = useState(item?.maturity_date ?? "");
  const [note, setNote] = useState(item?.note ?? "");

  async function save() {
    if (day && !(Number(day) >= 1 && Number(day) <= 31)) return setError("The day is a day of the month, 1 to 31.");
    const res = await call<string>("fp_save_investment", {
      p_id: item?.id ?? null,
      p_payload: {
        name,
        kind,
        shared,
        monthly_amount: monthly ? parseINR(monthly) : null,
        due_day: day || null,
        maturity_date: maturity || null,
        note,
      },
    });
    if (!res) return;
    router.push(`/app/investments/${res.data}`);
    router.refresh();
  }

  return (
    <FormPage
      title={item ? "Edit investment" : "Add investment"}
      back={item ? `/app/investments/${item.id}` : "/app/investments"}
      submit={item ? "Save changes" : "Add investment"}
      busy={busy}
      error={error}
      disabled={!name.trim()}
      onSubmit={save}
    >
      <Choice label="What is it" value={kind} options={INVESTMENT_KINDS} onChange={setKind} />
      <label className="field">
        <span className="field-label">Name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={kind === "gold" ? "e.g. Gold coins" : "e.g. Index fund SIP"}
          maxLength={60}
          required
        />
      </label>
      <div className="date-row">
        <label className="field">
          <span className="field-label">Monthly amount</span>
          <input
            className="input"
            inputMode="decimal"
            value={monthly}
            onChange={(e) => setMonthly(toINRInput(e.target.value))}
            placeholder="Optional"
          />
        </label>
        <label className="field">
          <span className="field-label">On day</span>
          <input
            className="input"
            inputMode="numeric"
            value={day}
            onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
            placeholder="Optional"
          />
        </label>
      </div>
      <label className="field">
        <span className="field-label">Matures on (optional)</span>
        <input className="input" type="date" value={maturity} onChange={(e) => setMaturity(e.target.value)} />
      </label>
      <Choice
        label="Who sees it"
        value={shared ? "family" : "personal"}
        options={[
          { id: "family", label: "Family" },
          { id: "personal", label: "Personal" },
        ]}
        onChange={(v) => setShared(v === "family")}
        hint={
          shared
            ? "Everyone in the family can see it. Only you can change it."
            : "Only you see it. The family sees your total, unless your privacy is set to Private."
        }
      />
      <label className="field">
        <span className="field-label">Note (optional)</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      </label>
    </FormPage>
  );
}
