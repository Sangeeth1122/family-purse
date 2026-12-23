"use client";

import { useState } from "react";
import Link from "next/link";
import { IconUserPlus } from "@tabler/icons-react";
import { formatINR, initials } from "@/lib/format";
import type { Family, MemberPeriod, UserRow } from "@/lib/types";
import InviteMembersSheet from "@/components/invite-members-sheet";
import { Line, ScreenHead } from "@/components/ui";

export default function FamilyDashboardView({
  me,
  family,
  members,
  period,
  month,
}: {
  me: UserRow;
  family: Family;
  members: UserRow[];
  period: MemberPeriod[];
  month: string;
}) {
  const [inviting, setInviting] = useState(false);
  const isAdmin = me.role === "admin";
  const familyTotal = period.reduce((s, p) => s + p.family, 0);

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={family.name} back="/app/dashboard">
        {isAdmin && (
          <button type="button" className="icon-btn" aria-label="Invite members" onClick={() => setInviting(true)}>
            <IconUserPlus size={18} />
          </button>
        )}
      </ScreenHead>

      <div className="card mx-5 p-4">
        <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Family spending, {month}</div>
        <div className="text-[28px] font-semibold num">{formatINR(familyTotal)}</div>
      </div>

      <div className="section-label">
        Members
        <Link href="/app/family/members" className="action">
          Manage
        </Link>
      </div>
      <div className="px-5 flex flex-col gap-2.5">
        {period.map((p) => (
          <Link key={p.user_id} href={`/app/family/${p.user_id}`} className="card p-4 block">
            <div className="flex items-center gap-3 mb-2">
              <div className="avatar" style={{ width: 36, height: 36, fontSize: 13 }}>
                {initials(p.name)}
              </div>
              <span className="text-[15.5px] font-bold truncate">
                {p.name}
                {p.user_id === me.id ? " (you)" : ""}
              </span>
              {p.role === "admin" && <span className="role-tag">Admin</span>}
            </div>
            <Line k="Family" v={formatINR(p.family)} />
            {p.project > 0 && <Line k="Projects" v={formatINR(p.project)} />}
            <Line
              k="Personal"
              v={p.personal === null ? <span className="t-tertiary">Private</span> : formatINR(p.personal)}
            />
          </Link>
        ))}
      </div>

      {inviting && (
        <InviteMembersSheet
          familyName={family.name}
          inviteCode={family.invite_code}
          members={members}
          onClose={() => setInviting(false)}
        />
      )}
    </div>
  );
}
