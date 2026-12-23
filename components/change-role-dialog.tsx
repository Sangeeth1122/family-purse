"use client";

import { useState } from "react";
import { useEsc } from "@/components/use-esc";
import { useRouter } from "next/navigation";
import { IconAlertCircle } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/client";
import { formatDayMonth, initials } from "@/lib/format";
import type { UserRow } from "@/lib/types";

export default function ChangeRoleDialog({
  member,
  meId,
  familyName,
  adminCount,
  onClose,
}: {
  member: UserRow;
  meId: string;
  familyName: string;
  adminCount: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [role, setRole] = useState<UserRow["role"]>(member.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Family role only — admin or member. Project roles are changed from the project.
  const options: { value: UserRow["role"]; title: string; sub: string }[] = [
    {
      value: "member",
      title: "Member",
      sub: "Manages their own spending, cards and loans, and joins projects they're invited to.",
    },
    {
      value: "admin",
      title: "Admin",
      sub: "Everything a member can do, plus managing members, categories and budgets for the whole family.",
    },
  ];

  const isLastAdmin = member.role === "admin" && adminCount <= 1;
  const blocked = isLastAdmin && role === "member";
  const joined = formatDayMonth(member.created_at);
  const joinedYear = new Date(member.created_at).getFullYear();

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (blocked) return;
    setError(null);
    setBusy(true);
    const { error: err } = await createClient().rpc("fp_change_family_role", {
      p_user_id: member.id,
      p_role: role,
    });
    setBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    onClose();
    router.refresh();
  }

  useEsc(true, onClose);

  return (
    <div
      className="dialog-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-role-title"
    >
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 mb-1">
          <div className="avatar" style={{ width: 40, height: 40, fontSize: 13 }}>
            {initials(member.name)}
          </div>
          <div>
            <h2 id="change-role-title" className="text-[17px] font-bold">
              {member.id === meId
                ? "Change your role"
                : `Change ${member.name}'s role`}
            </h2>
            <p className="text-[13px] font-semibold t-secondary">
              {familyName} · joined {joined} {joinedYear}
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="mt-4">
          <div className="flex flex-col gap-2">
            {options.map((o) => {
              const selected = role === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setRole(o.value)}
                  className="w-full text-left rounded-xl border px-4 py-3"
                  style={{
                    borderColor: selected ? "var(--text)" : "var(--border)",
                    background: selected ? "rgba(26,26,24,0.04)" : "var(--card)",
                  }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[16px] font-bold">
                      {o.title}{" "}
                      {member.role === o.value && (
                        <span className="t-tertiary text-[13.5px]">(current)</span>
                      )}
                    </span>
                    <span
                      className="rounded-full border flex items-center justify-center shrink-0"
                      style={{
                        width: 18,
                        height: 18,
                        borderColor: selected ? "var(--text)" : "var(--border)",
                      }}
                    >
                      {selected && (
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ background: "var(--text)" }}
                        />
                      )}
                    </span>
                  </div>
                  <p className="text-[13.5px] font-semibold t-secondary mt-0.5 leading-relaxed">
                    {o.sub}
                  </p>
                </button>
              );
            })}
          </div>

          {blocked && (
            <div className="perm-note mt-3" style={{ background: "rgba(176,86,47,0.08)" }}>
              <IconAlertCircle size={16} stroke={1.8} className="t-red shrink-0" />
              <p>
                A family needs at least one admin. Promote someone else before stepping
                down.
              </p>
            </div>
          )}

          {error && <p className="text-[14px] font-semibold t-red mb-3 mt-2">{error}</p>}
          <div className="flex gap-2.5 mt-4">
            <button
              type="button"
              className="btn btn-secondary flex-1"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary flex-1"
              disabled={busy || blocked || role === member.role}
            >
              {busy ? "Saving…" : "Save role"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
