"use client";

import { useState } from "react";
import Screen from "@/components/screen";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * The pencil on Profile's Name row. The same form renames the family when an
 * admin taps the Family row — only the title, label and hint change
 * (mockup `shared-edit-name`). Email is not editable: it is the sign-in identity.
 */
export default function NameForm({
  current,
  familyName,
  target = "user",
  familyId,
  onClose,
}: {
  current: string;
  /** The family's name, used in the hint. */
  familyName?: string | null;
  target?: "user" | "family";
  familyId?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isFamily = target === "family";

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const supabase = createClient();
    const { error: err } = isFamily
      ? await supabase.from("families").update({ name: name.trim() }).eq("id", familyId ?? "")
      : await supabase
          .from("users")
          .update({ name: name.trim() })
          .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "");
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    onClose();
    router.refresh();
  }


  return (
    <Screen title={isFamily ? "Edit family name" : "Edit name"} onClose={onClose}>
        <form onSubmit={onSubmit}>
          <div>
            <label className="field">
              <span className="field-label">{isFamily ? "Family name" : "Your name"}</span>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isFamily ? "e.g. The Ramans" : "Your name"}
                maxLength={40}
                required
              />
              <div className="field-hint">
                {isFamily
                  ? "Shown on the Family Dashboard and on every invite you send."
                  : `This is how you appear to everyone${
                      familyName ? ` in ${familyName}` : ""
                    } — on transactions, members and reports.`}
              </div>
            </label>
            {error && <p className="text-[14px] font-semibold t-red mb-3">{error}</p>}
            <div className="screen-actions">
              <button className="btn btn-primary w-full" disabled={busy || !name.trim()}>
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </form>
    </Screen>
  );
}
