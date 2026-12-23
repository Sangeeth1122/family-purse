import Link from "next/link";
import { IconFolder, IconPlus } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { formatINR } from "@/lib/format";
import type { ProjectTotals } from "@/lib/projects";
import type { Project } from "@/lib/types";
import { Empty, ScreenHead, Signed } from "@/components/ui";

export default async function ProjectsPage() {
  const supabase = await createClient();
  const [projectsRes, totalsRes] = await Promise.all([
    supabase.from("projects").select("*").order("created_at", { ascending: false }),
    supabase.rpc("fp_project_totals"),
  ]);
  if (projectsRes.error || totalsRes.error)
    throw failed("projects", "Could not load projects.", projectsRes, totalsRes);
  const projects = (projectsRes.data ?? []) as Project[];
  const all = (totalsRes.data ?? {}) as ProjectTotals;
  const totals = (id: string) => all[id] ?? { income: 0, spent: 0 };

  const group = (title: string, ps: Project[]) =>
    ps.length > 0 && (
      <>
        <div className="section-label">{title}</div>
        <div className="px-5 flex flex-col gap-2.5">
          {ps.map((p) => {
            const t = totals(p.id);
            return (
              <Link key={p.id} href={`/app/projects/${p.id}`} className="card p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[15.5px] font-semibold truncate">{p.name}</div>
                  <div className="text-[12.5px] font-semibold t-tertiary mt-0.5 num">
                    {formatINR(t.income)} in · {formatINR(t.spent)} out
                  </div>
                </div>
                <span className="text-[16px] font-bold num shrink-0">
                  <Signed amount={t.income - t.spent} />
                </span>
              </Link>
            );
          })}
        </div>
      </>
    );

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Projects" back="/app/dashboard">
        <Link href="/app/projects/new" className="icon-btn" aria-label="Add project">
          <IconPlus size={18} />
        </Link>
      </ScreenHead>
      {projects.length === 0 ? (
        <Empty icon={<IconFolder size={22} />} title="No projects yet">
          A project keeps its own income and spending, and shows the profit. A poultry batch is a good one.
        </Empty>
      ) : (
        <>
          {group("Running", projects.filter((p) => p.status === "active"))}
          {group("Finished", projects.filter((p) => p.status === "archived"))}
        </>
      )}
    </div>
  );
}
