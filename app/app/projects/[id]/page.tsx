import Link from "next/link";
import { notFound } from "next/navigation";
import { IconPencil } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { entryRow } from "@/lib/entry-row";
import { dateInIndia, formatDayMonth, formatINR } from "@/lib/format";
import { getPeople } from "@/lib/people";
import type { ProjectTotals } from "@/lib/projects";
import { getMe } from "@/lib/session";
import type { Project, ProjectMember, Transaction } from "@/lib/types";
import AddEntryButton from "@/components/add-entry-button";
import RemoveButton from "@/components/remove-button";
import RpcButton from "@/components/rpc-button";
import TransactionRow from "@/components/transaction-row";
import { Line, ScreenHead } from "@/components/ui";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, projectRes, membersRes, entriesRes, catsRes, totalsRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.from("projects").select("*").eq("id", id).maybeSingle(),
    supabase.from("project_members").select("*").eq("project_id", id),
    supabase
      .from("transactions")
      .select("*")
      .eq("scope_type", "project")
      .eq("scope_id", id)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("categories").select("id, name, color"),
    supabase.rpc("fp_project_totals"),
  ]);
  if (projectRes.error || entriesRes.error || totalsRes.error)
    throw failed("projects/[id]", "Could not load this project.", projectRes, entriesRes, totalsRes);
  const project = projectRes.data as Project | null;
  if (!project) notFound();

  const entries = (entriesRes.data ?? []) as Transaction[];
  const members = (membersRes.data ?? []) as ProjectMember[];
  const { income, spent } = ((totalsRes.data ?? {}) as ProjectTotals)[id] ?? { income: 0, spent: 0 };
  const profit = income - spent;
  const role = members.find((m) => m.user_id === me.id)?.role;
  const running = project.status === "active";
  const canManage = me.role === "admin" || role === "owner";
  const canAdd = running && (role === "owner" || role === "contributor");
  const cats = catsRes.data ?? [];
  const names = { meId: me.id, users: people, categories: cats };
  const nameOf = (uid: string) => (uid === me.id ? "You" : (people.find((p) => p.id === uid)?.name ?? "Family member"));

  const byCategory = new Map<string, number>();
  const byPerson = new Map<string, number>();
  for (const t of entries) {
    if (t.type !== "expense") continue;
    const c = cats.find((x) => x.id === t.category_id)?.name ?? "Uncategorised";
    byCategory.set(c, (byCategory.get(c) ?? 0) + t.amount);
    byPerson.set(t.created_by, (byPerson.get(t.created_by) ?? 0) + t.amount);
  }

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={project.name} back="/app/projects">
        {canManage && running && (
          <Link href={`/app/projects/${id}/edit`} className="icon-btn" aria-label="Edit project">
            <IconPencil size={18} />
          </Link>
        )}
      </ScreenHead>

      <div className="card mx-5 p-4">
        <div className="text-[13.5px] font-semibold t-secondary mb-1.5">
          {running ? (profit < 0 ? "Loss so far" : "Profit so far") : profit < 0 ? "Final loss" : "Final profit"}
        </div>
        <div className={`text-[28px] font-semibold num mb-2 ${profit < 0 ? "t-red" : profit > 0 ? "t-green" : ""}`}>
          {formatINR(Math.abs(profit))}
        </div>
        <Line k="Income" v={formatINR(income)} />
        <Line k="Spent" v={formatINR(spent)} />
        <div className="text-[12.5px] font-semibold t-tertiary mt-2">
          {[
            running ? null : "Finished",
            `started ${formatDayMonth(dateInIndia(new Date(project.created_at)))}`,
            project.target_date ? `expected finish ${formatDayMonth(project.target_date)}` : null,
            members.map((m) => nameOf(m.user_id)).join(", "),
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </div>

      {canAdd && (
        <div className="px-5 mt-3">
          <AddEntryButton prefill={{ projectId: id }}>Add to this project</AddEntryButton>
        </div>
      )}

      {byCategory.size > 0 && (
        <>
          <div className="section-label">Where it went</div>
          <div className="card mx-5 px-4 py-2.5">
            {[...byCategory]
              .sort((a, b) => b[1] - a[1])
              .map(([c, v]) => (
                <Line key={c} k={c} v={formatINR(v)} />
              ))}
            {byPerson.size > 1 && (
              <p className="text-[12.5px] font-semibold t-tertiary mt-1.5">
                Paid by: {[...byPerson].map(([uid, v]) => `${nameOf(uid)} ${formatINR(v)}`).join(" · ")}
              </p>
            )}
          </div>
        </>
      )}

      <div className="section-label">Entries</div>
      <div className="px-5 flex flex-col gap-2">
        {entries.length === 0 && <p className="text-[14px] font-semibold t-tertiary">Nothing yet.</p>}
        {entries.map((t) => (
          <TransactionRow
            key={t.id}
            t={{
              ...entryRow(t, names),
              subtitle: `${formatDayMonth(t.date)} · ${nameOf(t.created_by)}`,
            }}
          />
        ))}
      </div>

      {canManage && (
        <div className="px-5 mt-8 flex flex-col gap-2.5">
          <RpcButton
            fn="fp_update_project"
            args={{ p_id: id, p_payload: { status: running ? "archived" : "active" } }}
          >
            {running ? "Finish project" : "Reopen project"}
          </RpcButton>
          {me.role === "admin" && (
            <RemoveButton
              fn="fp_delete_project"
              args={{ p_id: id }}
              label="Delete project"
              title="Delete this project?"
              action="Delete"
              then="/app/projects"
            >
              {entries.length > 0
                ? `Its ${entries.length} entries stay. Spends become Family spends and count in the monthly budget of their month. To keep the profit record, finish the project instead.`
                : "It has no entries."}
            </RemoveButton>
          )}
        </div>
      )}
    </div>
  );
}
