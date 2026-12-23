"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CardItem } from "@/lib/types";
import FormPage from "@/components/form-page";
import SharingFields from "@/components/sharing-fields";
import { createClient } from "@/lib/supabase/client";
import { useRpc } from "@/components/use-rpc";

export default function CardForm({
  card,
  meId,
  members,
}: {
  card?: CardItem;
  meId: string;
  members: { id: string; name: string }[];
}) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [name, setName] = useState(card?.name ?? "");
  const [dueDay, setDueDay] = useState(card?.due_day ? String(card.due_day) : "");
  const [shared, setShared] = useState(card?.shared ?? false);
  const [allowed, setAllowed] = useState<string[]>(card?.allowed_user_ids ?? []);
  const [saving, setSaving] = useState(false);
  const back = card ? `/app/cards/${card.id}` : "/app/cards";

  async function save() {
    const day = dueDay ? Number(dueDay) : null;
    if (day !== null && !(day >= 1 && day <= 31)) {
      setError("The due day is a day of the month, 1 to 31.");
      return;
    }
    if (card) {
      const ok = await call("fp_update_card", {
        p_id: card.id,
        p_payload: { name, due_day: day, shared, allowed_user_ids: shared ? [] : allowed },
      });
      if (!ok) return;
    } else {
      setSaving(true);
      const { error: err } = await createClient()
        .from("credit_cards")
        .insert({ user_id: meId, name: name.trim(), due_day: day, shared, allowed_user_ids: shared ? [] : allowed });
      setSaving(false);
      if (err) {
        setError(err.message);
        return;
      }
    }
    router.push(back);
    router.refresh();
  }

  return (
    <FormPage
      title={card ? "Edit card" : "Add card"}
      back={back}
      submit={card ? "Save changes" : "Add card"}
      busy={busy || saving}
      error={error}
      disabled={!name.trim()}
      onSubmit={save}
    >
      <label className="field">
        <span className="field-label">Card name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. HDFC Millennia"
          maxLength={40}
          required
        />
        <span className="field-hint block">Just a name. No card numbers needed.</span>
      </label>
      <label className="field">
        <span className="field-label">Bill due on day (optional)</span>
        <input
          className="input"
          inputMode="numeric"
          value={dueDay}
          onChange={(e) => setDueDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
          placeholder="e.g. 18"
        />
        <span className="field-hint block">You get a reminder three days before.</span>
      </label>
      <SharingFields
        what="card"
        shared={shared}
        onShared={setShared}
        allowed={allowed}
        onAllowed={setAllowed}
        members={members}
      />
    </FormPage>
  );
}
