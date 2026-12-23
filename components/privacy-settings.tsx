"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Privacy, UserRow } from "@/lib/types";
import { Choice, Toggle } from "@/components/ui";
import { useRpc } from "@/components/use-rpc";

const PRIVACY: { id: Privacy; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "totals", label: "Totals only" },
  { id: "private", label: "Private" },
];

const HINT: Record<Privacy, string> = {
  open: "The family sees each of your Personal entries and your income.",
  totals: "The family sees how much you spent on Personal in total, not on what. Your income is hidden.",
  private: "The family only sees that you keep Personal spending private.",
};

export default function PrivacySettings({
  me,
  familyDefault,
  hasOthers,
}: {
  me: UserRow;
  /** The setting new members start with. Null when this person cannot set it. */
  familyDefault: Privacy | null;
  hasOthers: boolean;
}) {
  const router = useRouter();
  const { error, call } = useRpc();
  const [privacy, setPrivacy] = useState<Privacy>(me.privacy);
  const [tab, setTab] = useState(me.home_tab);
  const [owes, setOwes] = useState(me.track_owes);
  const [fallback, setFallback] = useState(familyDefault);

  /** Shows the choice at once and puts it back if saving fails. */
  async function save<T>(fn: string, args: Record<string, unknown>, next: T, was: T, set: (v: T) => void) {
    set(next);
    if (await call(fn, args)) router.refresh();
    else set(was);
  }
  const pref = <T,>(key: string, next: T, was: T, set: (v: T) => void) =>
    save("fp_set_preferences", { p_payload: { [key]: next } }, next, was, set);

  return (
    <div className="card mx-5 px-4 pt-4 pb-1">
      <Choice
        label="What the family sees of your Personal spending"
        value={privacy}
        options={PRIVACY}
        onChange={(v) => pref("privacy", v, privacy, setPrivacy)}
        hint={`${HINT[privacy]} Family and project entries are always visible. If you pay with someone else's card or account, they see that spend.`}
      />
      <Choice
        label="Home opens on"
        value={tab}
        options={[
          { id: "me", label: "Me" },
          { id: "family", label: "Family" },
        ]}
        onChange={(v) => pref("home_tab", v, tab, setTab)}
      />
      {hasOthers && (
        <Toggle
          label="Keep track of who owes whom"
          hint="Lets you say you covered part of a cost for someone, and keeps a running line between you."
          on={owes}
          onChange={(v) => pref("track_owes", v, owes, setOwes)}
        />
      )}
      {fallback && (
        <div className="mt-3">
          <Choice
            label="New family members start with"
            value={fallback}
            options={PRIVACY}
            onChange={(v) =>
              save<Privacy | null>("fp_set_family_default_privacy", { p_privacy: v }, v, fallback, setFallback)
            }
            hint="They can change it for themselves. This does not affect anyone already in the family."
          />
        </div>
      )}
      {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}
    </div>
  );
}
