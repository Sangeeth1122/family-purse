"use client";

import BrandMark from "@/components/brand-mark";
import { downloadEntries } from "@/lib/export";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  IconCalendar,
  IconCash,
  IconChevronRight,
  IconDownload,
  IconHome,
  IconLink,
  IconLogout,
  IconMail,
  IconPencil,
  IconTags,
  IconTrash,
  IconUser,
  IconUserPlus,
  IconPalette,
} from "@tabler/icons-react";
import { dateInIndia, formatDate, initials } from "@/lib/format";
import type { Family, UserRow } from "@/lib/types";
import PrivacySettings from "@/components/privacy-settings";
import NameForm from "@/components/name-form";
import InviteMembers from "@/components/invite-members";

export default function ProfileView({
  me,
  family,
  members,
  defaultEmail,
}: {
  me: UserRow;
  family: Family | null;
  members: UserRow[];
  defaultEmail: string;
}) {
  const router = useRouter();
  const [editingName, setEditingName] = useState(false);
  const [editingFamily, setEditingFamily] = useState(false);
  const [inviting, setInviting] = useState(false);

  const isAdmin = me.role === "admin";

  async function onLogout() {
    const { createClient } = await import("@/lib/supabase/client");
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen pb-24">
      <div className="flex items-center justify-between gap-3 px-4 pt-5 pb-1">
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold t-secondary">You</p>
          <h1 className="text-[20px] font-extrabold">Profile</h1>
        </div>
        <BrandMark />
      </div>

      <div className="hero mx-4 mt-2.5 mb-1">
        <div className="flex items-center gap-3.5">
          <div
            className="flex items-center justify-center rounded-2xl text-[22px] font-extrabold shrink-0"
            style={{ width: 58, height: 58, background: "var(--on-hero-chip)" }}
          >
            {initials(me.name)}
          </div>
          <div className="min-w-0">
            <div className="text-[20px] font-extrabold truncate">{me.name}</div>
            <p className="text-[12.5px] font-semibold hero-soft mt-0.5">
              {me.role === "admin" ? "Admin of the family" : "Member"}
              {family ? ` · ${family.name}` : ""}
            </p>
          </div>
          <button
            type="button"
            aria-label="Edit name"
            className="hero-chip ml-auto shrink-0"
            style={{ cursor: "pointer" }}
            onClick={() => setEditingName(true)}
          >
            <IconPencil size={13} />
          </button>
        </div>
      </div>

      <div className="card mx-4 overflow-hidden">
        <Row leftIcon={<IconUser size={16} />} k="Name" v={me.name} onTap={() => setEditingName(true)} rightIcon={<IconPencil size={14} />} />
        <Row leftIcon={<IconMail size={16} />} k="Email" v={defaultEmail} />
      </div>

      {family && (
        <>
          <div className="section-label">Family</div>
          <div className="card mx-4 overflow-hidden">
            <Row
              leftIcon={<IconHome size={16} />}
              k="Family"
              v={family.name}
              onTap={isAdmin ? () => setEditingFamily(true) : undefined}
              rightIcon={isAdmin ? <IconPencil size={14} /> : undefined}
            />
            <Row
              leftIcon={<IconCalendar size={16} />}
              k="Member since"
              v={formatDate(dateInIndia(new Date(me.created_at)))}
            />
            <Row
              leftIcon={<IconUserPlus size={16} />}
              k="Members"
              v={`${members.length}`}
              onTap={() => router.push("/app/family/members")}
              rightIcon={<IconChevronRight size={14} />}
            />
          </div>
        </>
      )}

      {family && (
        <>
          <div className="section-label">Privacy and home</div>
          <PrivacySettings
            me={me}
            familyDefault={isAdmin ? family.default_privacy : null}
            hasOthers={members.length > 1}
          />
          <div className="section-label">Yours alone</div>
          <div className="card mx-4 overflow-hidden">
            <Row
              leftIcon={<IconDownload size={16} />}
              k="Download entries"
              v="A spreadsheet of everything you can see"
              onTap={() => void downloadEntries()}
              rightIcon={<IconChevronRight size={14} />}
            />
            <Row
              leftIcon={<IconPalette size={16} />}
              k="Appearance"
              v="Theme and night mode"
              onTap={() => router.push("/app/profile/appearance")}
              rightIcon={<IconChevronRight size={14} />}
            />
          </div>

          <div className="section-label">Your entries</div>
          <div className="card mx-4 overflow-hidden">
            <Row
              leftIcon={<IconCash size={16} />}
              k="Income sources"
              v="Salary, rent and the rest"
              onTap={() => router.push("/app/profile/income")}
              rightIcon={<IconChevronRight size={14} />}
            />
            <Row
              leftIcon={<IconTrash size={16} />}
              k="Recently deleted"
              v="Bring an entry back within 30 days"
              onTap={() => router.push("/app/profile/deleted")}
              rightIcon={<IconChevronRight size={14} />}
            />
          </div>
        </>
      )}

      {family && isAdmin && (
        <>
          <div className="mx-4 mt-3">
            <button
              type="button"
              className="card w-full p-4 flex items-center gap-3 text-left"
              style={{ borderColor: "var(--border)" }}
              onClick={() => setInviting(true)}
            >
              <span className="text-[17px] t-secondary flex-shrink-0">
                <IconLink size={16} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[12px] font-bold t-tertiary uppercase tracking-[0.02em] mb-[3px]">
                  Invite someone
                </div>
                <div className="text-[15px] font-semibold">
                  Share your family&apos;s join code
                </div>
              </div>
              <span className="text-[16px] t-tertiary flex-shrink-0">
                <IconChevronRight size={14} />
              </span>
            </button>
          </div>
        </>
      )}

      {family && (isAdmin || me.can_manage_budgets) && (
        <>
          <div className="section-label">Categories</div>
          <div className="card mx-4 overflow-hidden">
            <Row
              leftIcon={<IconTags size={16} />}
              k="Manage categories"
              v={isAdmin ? "Add, rename, and mark what is essential" : "Mark what is essential"}
              onTap={() => router.push("/app/family/categories")}
              rightIcon={<IconChevronRight size={14} />}
            />
          </div>
        </>
      )}

      <div className="mx-4 mt-6">
        <button type="button" className="btn btn-danger w-full" onClick={onLogout}>
          <IconLogout size={16} /> Log out
        </button>
        <p className="text-center text-[12.5px] font-semibold t-tertiary mt-5">
          Family Purse — self-hosted, no ads, no third parties.
        </p>
      </div>

      {editingName && (
        <NameForm
          current={me.name}
          familyName={family?.name ?? null}
          onClose={() => setEditingName(false)}
        />
      )}
      {editingFamily && family && (
        <NameForm
          current={family.name}
          target="family"
          familyId={family.id}
          onClose={() => setEditingFamily(false)}
        />
      )}
      {inviting && family && (
        <InviteMembers
          familyName={family.name}
          inviteCode={family.invite_code}
          members={members}
          onClose={() => setInviting(false)}
        />
      )}
    </div>
  );
}

function Row({
  leftIcon,
  k,
  v,
  rightIcon,
  onTap,
}: {
  leftIcon?: React.ReactNode;
  k: string;
  v: string;
  rightIcon?: React.ReactNode;
  onTap?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onTap}
      className="w-full flex items-center gap-3 px-4 py-3.5 border-t first:border-t-0 text-left disabled:opacity-100"
      style={{ borderColor: "var(--border)", cursor: onTap ? "pointer" : "default" }}
      disabled={!onTap}
    >
      {leftIcon && <span className="text-[17px] t-secondary flex-shrink-0">{leftIcon}</span>}
      <div className="flex-1 min-w-0">
        <div className="text-[12px] font-bold t-tertiary uppercase tracking-[0.02em] mb-[3px]">{k}</div>
        <div className="text-[15px] font-semibold">{v}</div>
      </div>
      {rightIcon && <span className="text-[16px] t-tertiary flex-shrink-0">{rightIcon}</span>}
    </button>
  );
}