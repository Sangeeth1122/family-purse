"use client";

import { useState } from "react";
import { useEsc } from "@/components/use-esc";
import { IconCheck, IconUserPlus, IconX } from "@tabler/icons-react";
import { initials } from "@/lib/format";
import type { UserRow } from "@/lib/types";

export default function InviteMembersSheet({
  familyName,
  inviteCode,
  members,
  onClose,
}: {
  familyName: string;
  inviteCode: string;
  members: UserRow[];
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(inviteCode);
    } catch {
      // Clipboard may be unavailable; still confirm visually.
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  async function shareCode() {
    const text = `Join ${familyName} on Family Purse. Your join code is ${inviteCode}.`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "Family Purse", text });
        return;
      } catch {
        // Share dismissed or unavailable; fall back to copying.
      }
    }
    await copyCode();
  }

  useEsc(true, onClose);

  return (
    <div
      className="sheet-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-members-title"
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        <div className="sheet-head">
          <h2 id="invite-members-title">Invite to family</h2>
          <button type="button" className="close-btn" aria-label="Close" onClick={onClose}>
            <IconX size={16} />
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="avatar" style={{ width: 44, height: 44, fontSize: 14 }}>
            {initials(familyName)}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[16.5px] font-bold truncate">{familyName}</div>
            <div className="text-[14px] font-semibold t-tertiary mt-0.5">
              {members.length} {members.length === 1 ? "member" : "members"}
            </div>
          </div>
        </div>

        <div className="mt-5">
          <div className="text-[13px] font-bold uppercase tracking-wide t-secondary mb-1.5">
            Family join code
          </div>
          <button
            type="button"
            className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-xl border"
            style={{ borderColor: "var(--border)" }}
            onClick={copyCode}
          >
            <span className="text-[16.5px] font-bold tracking-wide num">{inviteCode}</span>
            {copied ? (
              <span className="flex items-center gap-1 text-[13.5px] font-bold t-green">
                <IconCheck size={14} /> Copied
              </span>
            ) : (
              <span className="text-[13.5px] font-bold t-secondary">Copy code</span>
            )}
          </button>
          <p className="field-hint">
            Share this with someone you trust. They enter it on the Join family screen
            after signing up. Everyone who joins starts as a Member; an admin can promote
            them afterwards from Members.
          </p>
        </div>

        <div className="flex gap-2.5 mt-6">
          <button type="button" className="btn btn-secondary flex-1" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary flex-1" onClick={shareCode}>
            <IconUserPlus size={16} /> Share join code
          </button>
        </div>
      </div>
    </div>
  );
}