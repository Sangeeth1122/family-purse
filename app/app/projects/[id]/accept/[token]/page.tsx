import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import {
  IconAlertCircle,
  IconFolderOpen,
  IconShield,
  IconWallet,
} from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { formatINR, initials } from "@/lib/format";
import { projectSpend } from "@/lib/projects";
import type {
  Project,
  ProjectInvitation,
  ProjectMember,
  ProjectRole,
  Transaction,
  UserRow,
} from "@/lib/types";
import AcceptInvitationButton from "@/components/accept-invitation-button";

export const metadata: Metadata = {
  title: "Join a project — Family Purse",
};

const ROLE_LABEL: Record<ProjectRole, string> = {
  owner: "Owner",
  contributor: "Contributor",
  viewer: "Viewer",
};

const ROLE_NOTE: Record<ProjectRole, string> = {
  owner:
    "An owner can add and edit any transaction in this project, change its budget and invite others. It changes nothing about your family role.",
  contributor:
    "A contributor can add and edit their own transactions in this project. A viewer can only look. Neither changes anything about your family role.",
  viewer:
    "A viewer can see everything this project has spent but cannot add or edit transactions. It changes nothing about your family role.",
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col px-5 pt-6 pb-8">
      <div className="invite-brand">
        <div className="mark">
          <IconWallet size={16} stroke={2} />
        </div>
        <div className="name">Family Purse</div>
      </div>
      {children}
    </div>
  );
}

function Invalid({ message }: { message: string }) {
  return (
    <Shell>
      <div className="icon-circle warn">
        <IconAlertCircle size={26} stroke={1.8} />
      </div>
      <div className="invite-headline">This invite is no longer valid</div>
      <div className="invite-subtext">{message}</div>
      <div className="mt-auto" />
      <div className="btn-stack">
        <Link href="/app/projects" className="btn btn-primary">
          Back to projects
        </Link>
      </div>
    </Shell>
  );
}

export default async function AcceptInvitationPage({
  params,
}: {
  params: Promise<{ id: string; token: string }>;
}) {
  const { id, token } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/app/projects/${id}/accept/${token}`);
  }

  const [invRes, projectRes, membersRes, usersRes, txnsRes] = await Promise.all([
    supabase
      .from("project_invitations")
      .select("*")
      .eq("token", token)
      .eq("project_id", id)
      .maybeSingle(),
    supabase.from("projects").select("*").eq("id", id).maybeSingle(),
    supabase.from("project_members").select("*").eq("project_id", id),
    supabase.from("users").select("*"),
    supabase.from("transactions").select("*"),
  ]);

  const invitation = invRes.data as ProjectInvitation | null;
  const project = projectRes.data as Project | null;

  if (!invitation || !project) {
    return <Invalid message="This invite link is invalid or has been removed." />;
  }

  if (new Date(invitation.expires_at) < new Date()) {
    return (
      <Invalid message="It expired before it was used. Ask whoever invited you to send a new one." />
    );
  }
  if (invitation.status === "cancelled") {
    return <Invalid message="It was cancelled by whoever sent it." />;
  }
  if (invitation.status === "accepted") {
    return <Invalid message="It has already been used." />;
  }
  if (invitation.invitee_id !== user.id) {
    return <Invalid message="This invite was sent to someone else's account." />;
  }

  const users = (usersRes.data ?? []) as UserRow[];
  const members = (membersRes.data ?? []) as ProjectMember[];
  const txns = (txnsRes.data ?? []) as Transaction[];
  const byId = new Map(users.map((u) => [u.id, u]));

  const inviter = byId.get(invitation.inviter_id) ?? null;
  const spent = projectSpend(txns, project.id);
  const alreadyIn = members
    .map((m) => byId.get(m.user_id))
    .filter((u): u is UserRow => Boolean(u));

  return (
    <Shell>
      <div className="icon-circle">
        <IconFolderOpen size={26} stroke={1.8} />
      </div>
      <div className="invite-headline">Join {project.name}?</div>
      <div className="invite-subtext">
        <b>{inviter?.name ?? "Someone"}</b> invited you to this project. Joining lets you
        log spends against it and see everything it has spent so far.
      </div>

      <div className="detail-card">
        <div className="d-row">
          <span className="d-k">Project</span>
          <span className="d-v">{project.name}</span>
        </div>
        <div className="d-row">
          <span className="d-k">Budget</span>
          <span className="d-v">
            {project.budget
              ? `${formatINR(spent)} of ${formatINR(project.budget)}`
              : `${formatINR(spent)} spent · no budget set`}
          </span>
        </div>
        <div className="d-row">
          <span className="d-k">You join as</span>
          <span className="role-pill">{ROLE_LABEL[invitation.role]}</span>
        </div>
        {alreadyIn.length > 0 && (
          <div className="d-row">
            <span className="d-k">Already in</span>
            <div className="avatars">
              {alreadyIn.slice(0, 5).map((u) => (
                <span key={u.id} title={u.name}>
                  {initials(u.name)[0]}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="perm-note">
        <IconShield size={16} stroke={1.8} />
        <p>{ROLE_NOTE[invitation.role]}</p>
      </div>

      <div className="mt-auto" />
      <div className="btn-stack">
        <AcceptInvitationButton token={token} />
        <Link href="/app/projects" className="btn btn-quiet">
          Not now
        </Link>
      </div>
    </Shell>
  );
}
