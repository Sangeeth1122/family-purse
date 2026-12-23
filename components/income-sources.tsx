"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ordinalDay } from "@/lib/bills";
import { createClient } from "@/lib/supabase/client";
import type { IncomeSource } from "@/lib/types";
import { Toggle } from "@/components/ui";

/** The names income is recorded under. One that comes every month can remind
 *  its owner when it has not been entered. */
export default function IncomeSources({
  sources,
  meId,
  familyId,
}: {
  sources: IncomeSource[];
  meId: string;
  familyId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(work: PromiseLike<{ error: { message: string; code?: string } | null }>) {
    setError(null);
    const { error: err } = await work;
    if (err) {
      setError(err.code === "23505" ? "You already have a source with that name." : err.message);
      return false;
    }
    router.refresh();
    return true;
  }
  const table = () => createClient().from("income_sources");

  return (
    <div className="px-5">
      <div className="flex flex-col gap-2.5">
        {sources.map((s) => (
          <div key={s.id} className="card px-4 py-3.5">
            <button
              type="button"
              className="w-full flex items-center justify-between gap-3 text-left"
              aria-expanded={open === s.id}
              onClick={() => setOpen(open === s.id ? null : s.id)}
            >
              <span className={`text-[15px] font-semibold ${s.active ? "" : "t-tertiary"}`}>{s.name}</span>
              <span className="text-[12.5px] font-semibold t-tertiary">
                {!s.active
                  ? "Hidden"
                  : s.regular && s.expected_day
                    ? `Expected by the ${ordinalDay(s.expected_day)}`
                    : "No reminder"}
              </span>
            </button>
            {open === s.id && (
              <SourceEditor
                source={s}
                onSave={async (row) => {
                  if (await run(table().update(row).eq("id", s.id))) setOpen(null);
                }}
              />
            )}
          </div>
        ))}
      </div>

      <form
        className="flex gap-2.5 mt-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!adding.trim()) return;
          if (await run(table().insert({ family_id: familyId, user_id: meId, name: adding.trim() }))) setAdding("");
        }}
      >
        <input
          className="input flex-1"
          aria-label="New income source"
          placeholder="Add another source"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          maxLength={40}
        />
        <button type="submit" className="btn btn-primary" disabled={!adding.trim()}>
          Add
        </button>
      </form>
      {error && <p className="text-[14px] font-semibold t-red mt-3">{error}</p>}
      <p className="text-[13px] font-medium t-tertiary leading-relaxed mt-4">
        These are yours alone. Income always belongs to the person who received it.
      </p>
    </div>
  );
}

function SourceEditor({ source, onSave }: { source: IncomeSource; onSave: (row: Partial<IncomeSource>) => void }) {
  const [name, setName] = useState(source.name);
  const [regular, setRegular] = useState(source.regular);
  const [day, setDay] = useState(source.expected_day ? String(source.expected_day) : "1");
  const [active, setActive] = useState(source.active);
  const dayNumber = Math.min(31, Math.max(1, Number(day) || 1));
  return (
    <div className="mt-3 pt-3 border-t" style={{ borderColor: "var(--border)" }}>
      <input
        className="input"
        aria-label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={40}
      />
      <Toggle
        label="Comes every month"
        hint="Reminds you if it has not been entered."
        on={regular}
        onChange={setRegular}
      />
      {regular && (
        <label className="field">
          <span className="field-label">Expected by day</span>
          <input
            className="input"
            inputMode="numeric"
            value={day}
            onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))}
          />
        </label>
      )}
      <Toggle label="Show when adding income" on={active} onChange={setActive} />
      <button
        type="button"
        className="btn btn-primary w-full mt-2"
        disabled={!name.trim()}
        onClick={() =>
          onSave({ name: name.trim(), regular, expected_day: regular ? dayNumber : null, active })
        }
      >
        Save
      </button>
    </div>
  );
}
