"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseINR, toINRInput } from "@/lib/format";
import type { AccountItem, AccountType } from "@/lib/types";
import FormPage from "@/components/form-page";
import SharingFields from "@/components/sharing-fields";
import { Choice } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { useRpc } from "@/components/use-rpc";

export default function AccountForm({
  account,
  meId,
  familyId,
  members,
}: {
  account?: AccountItem;
  meId: string;
  familyId: string;
  members: { id: string; name: string }[];
}) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? "bank");
  const [opening, setOpening] = useState(account?.opening_balance ? String(account.opening_balance) : "");
  const [shared, setShared] = useState(account?.shared ?? false);
  const [allowed, setAllowed] = useState<string[]>(account?.allowed_user_ids ?? []);
  const [saving, setSaving] = useState(false);
  const back = account ? `/app/accounts/${account.id}` : "/app/accounts";

  async function save() {
    const lent = shared ? [] : allowed;
    if (account) {
      const ok = await call("fp_update_account", {
        p_id: account.id,
        p_payload: {
          name,
          ...(account.counted_on ? {} : { opening_balance: parseINR(opening) }),
          shared,
          allowed_user_ids: lent,
        },
      });
      if (!ok) return;
    } else {
      setSaving(true);
      const { error: err } = await createClient().from("accounts").insert({
        family_id: familyId,
        user_id: meId,
        name: name.trim(),
        type,
        opening_balance: parseINR(opening),
        shared,
        allowed_user_ids: lent,
      });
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
      title={account ? "Edit account" : "Add account"}
      back={back}
      submit={account ? "Save changes" : "Add account"}
      busy={busy || saving}
      error={error}
      disabled={!name.trim()}
      onSubmit={save}
    >
      <label className="field">
        <span className="field-label">Account name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. SBI savings"
          maxLength={60}
          required
        />
      </label>
      {!account && (
        <Choice<AccountType>
          label="Type"
          value={type}
          options={[
            { id: "bank", label: "Bank" },
            { id: "savings", label: "Savings" },
            { id: "cash", label: "Cash" },
            { id: "wallet", label: "Wallet" },
          ]}
          onChange={setType}
        />
      )}
      {account?.counted_on ? (
        <p className="field-hint mb-4">
          The balance comes from your last balance check. To correct it, check again from Home.
        </p>
      ) : (
        <label className="field">
          <span className="field-label">Balance when you added it</span>
          <input
            className="input"
            inputMode="decimal"
            value={opening}
            onChange={(e) => setOpening(toINRInput(e.target.value))}
            placeholder="0"
          />
          <span className="field-hint block">Entries paid from or into this account move it from there.</span>
        </label>
      )}
      <SharingFields
        what="account"
        shared={shared}
        onShared={setShared}
        allowed={allowed}
        onAllowed={setAllowed}
        members={members}
      />
    </FormPage>
  );
}
