"use client";

import { Choice } from "@/components/ui";

/** Personal or Family, and for a Personal one, who else may pay with it. */
export default function SharingFields({
  what,
  shared,
  onShared,
  allowed,
  onAllowed,
  members,
}: {
  what: "card" | "account";
  shared: boolean;
  onShared: (v: boolean) => void;
  allowed: string[];
  onAllowed: (ids: string[]) => void;
  /** Everyone in the family except the owner. */
  members: { id: string; name: string }[];
}) {
  return (
    <>
      <Choice
        label="Whose is it"
        value={shared ? "family" : "personal"}
        options={[
          { id: "personal", label: "Personal" },
          { id: "family", label: "Family" },
        ]}
        onChange={(v) => onShared(v === "family")}
        hint={
          shared
            ? `Everyone in the family can use this ${what} and see what is on it. Only you can change it.`
            : `Only you see this ${what}. You always see every spend made with it, whoever made it.`
        }
      />
      {!shared && members.length > 0 && (
        <div className="field">
          <span className="field-label">Who else may pay with it</span>
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const on = allowed.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  className={`chip ${on ? "active" : ""}`}
                  onClick={() => onAllowed(on ? allowed.filter((x) => x !== m.id) : [...allowed, m.id])}
                >
                  {m.name}
                </button>
              );
            })}
          </div>
          <p className="field-hint">
            They can pick this {what} when adding a spend, but don&apos;t see its balance. The app tells them
            you will see the spend.
          </p>
        </div>
      )}
    </>
  );
}
