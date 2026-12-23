"use client";

import { useState } from "react";
import { dateInIndia, formatDate, formatINR, initials } from "@/lib/format";
import type { MemberPeriod, UserRow } from "@/lib/types";
import type { OpenBalance } from "@/lib/family";
import ChangeRoleDialog from "@/components/change-role-dialog";
import RemoveMemberDialog from "@/components/remove-member-dialog";
import { Line, ScreenHead } from "@/components/ui";

export default function MemberDetailView({
  me,
  member,
  familyName,
  period,
  month,
  byCategory,
  openBalance,
  adminCount,
}: {
  me: UserRow;
  member: UserRow;
  familyName: string;
  period: MemberPeriod;
  month: string;
  /** Their Family spends this month. Personal ones are never broken down here. */
  byCategory: { id: string; name: string; color: string; amount: number }[];
  openBalance: OpenBalance;
  adminCount: number;
}) {
  const [changingRole, setChangingRole] = useState(false);
  const [removing, setRemoving] = useState(false);
  const isSelf = member.id === me.id;

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={isSelf ? "You" : member.name} back="/app/family" />

      <div className="flex items-center gap-3.5 px-5 pb-4">
        <div className="avatar" style={{ width: 52, height: 52, fontSize: 18 }}>
          {initials(member.name)}
        </div>
        <div className="min-w-0">
          <div className="text-[17px] font-bold truncate">
            {member.name} <span className="role-tag">{member.role === "admin" ? "Admin" : "Member"}</span>
          </div>
          <p className="text-[13px] font-medium t-tertiary truncate mt-0.5">
            Joined {formatDate(dateInIndia(new Date(member.created_at)))}
          </p>
        </div>
      </div>

      <div className="card mx-5 p-4">
        <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Spent in {month}</div>
        <Line k="Family" v={formatINR(period.family)} strong />
        <Line k="Projects" v={formatINR(period.project)} />
        <Line
          k="Personal"
          v={period.personal === null ? <span className="t-tertiary">Private</span> : formatINR(period.personal)}
        />
      </div>

      <div className="section-label">Family spending by category</div>
      <div className="card mx-5 px-4 py-2.5">
        {byCategory.length === 0 && (
          <p className="text-[14px] font-semibold t-tertiary py-1.5">No family spending this month.</p>
        )}
        {byCategory.map((c) => (
          <Line
            key={c.id}
            k={
              <span className="flex items-center gap-2">
                <span className="dot" style={{ background: c.color }} />
                {c.name}
              </span>
            }
            v={formatINR(c.amount)}
          />
        ))}
      </div>

      {me.role === "admin" && !isSelf && (
        <div className="flex gap-2.5 px-5 mt-8">
          <button type="button" className="btn btn-secondary flex-1" onClick={() => setChangingRole(true)}>
            Change role
          </button>
          <button type="button" className="btn btn-danger flex-1" onClick={() => setRemoving(true)}>
            Remove
          </button>
        </div>
      )}

      {changingRole && (
        <ChangeRoleDialog
          member={member}
          meId={me.id}
          familyName={familyName}
          adminCount={adminCount}
          onClose={() => setChangingRole(false)}
        />
      )}
      {removing && (
        <RemoveMemberDialog
          member={member}
          meId={me.id}
          familyName={familyName}
          openBalance={openBalance}
          onClose={() => setRemoving(false)}
        />
      )}
    </div>
  );
}
