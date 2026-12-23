import { redirect } from "next/navigation";
import ProjectForm from "@/components/project-form";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { Project, ProjectMember, ProjectRole } from "@/lib/types";

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, projectRes, membersRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.from("projects").select("*").eq("id", id).maybeSingle(),
    supabase.from("project_members").select("*").eq("project_id", id),
  ]);
  const project = projectRes.data as Project | null;
  const roles: Record<string, ProjectRole> = Object.fromEntries(
    ((membersRes.data ?? []) as ProjectMember[]).map((m) => [m.user_id, m.role]),
  );
  if (!project || project.status !== "active" || !(me.role === "admin" || roles[me.id] === "owner"))
    redirect(`/app/projects`);
  return <ProjectForm project={project} roles={roles} people={people} meId={me.id} />;
}
