"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Project, ProjectRole } from "@/lib/types";
import FormPage from "@/components/form-page";
import { useRpc } from "@/components/use-rpc";

type Person = { id: string; name: string };
type Role = ProjectRole | "none";

const ROLES: { id: Role; label: string }[] = [
  { id: "none", label: "Not in it" },
  { id: "viewer", label: "Can see" },
  { id: "contributor", label: "Can add entries" },
  { id: "owner", label: "Owner" },
];

export default function ProjectForm({
  project,
  roles,
  people,
  meId,
}: {
  project?: Project;
  /** Who is in it now. Left out for a new project. */
  roles?: Record<string, ProjectRole>;
  people: Person[];
  meId: string;
}) {
  const router = useRouter();
  const { busy, error, setError, call } = useRpc();
  const [name, setName] = useState(project?.name ?? "");
  const [target, setTarget] = useState(project?.target_date ?? "");
  const [team, setTeam] = useState<Record<string, Role>>(() =>
    Object.fromEntries(
      people.map((p) => [p.id, roles ? (roles[p.id] ?? "none") : p.id === meId ? "owner" : "contributor"]),
    ),
  );
  const back = project ? `/app/projects/${project.id}` : "/app/projects";

  async function save() {
    const members = Object.entries(team)
      .filter(([, role]) => role !== "none")
      .map(([user_id, role]) => ({ user_id, role }));
    if (!members.some((m) => m.role === "owner")) return setError("A project needs at least one owner.");

    let id = project?.id;
    if (id) {
      if (!(await call("fp_update_project", { p_id: id, p_payload: { name, target_date: target || null } }))) return;
      if (!(await call("fp_set_project_members", { p_project: id, p_members: members }))) return;
    } else {
      const res = await call<{ id: string }>("fp_create_project", {
        p_payload: { name, target_date: target || null, members },
      });
      if (!res) return;
      id = res.data.id;
    }
    router.push(`/app/projects/${id}`);
    router.refresh();
  }

  return (
    <FormPage
      title={project ? "Edit project" : "Add project"}
      back={back}
      submit={project ? "Save changes" : "Add project"}
      busy={busy}
      error={error}
      disabled={!name.trim()}
      onSubmit={save}
    >
      <label className="field">
        <span className="field-label">Project name</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Batch 14"
          maxLength={80}
          required
        />
      </label>
      <label className="field">
        <span className="field-label">Expected finish (optional)</span>
        <input className="input" type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
      </label>
      <div className="field">
        <span className="field-label">Who is in it</span>
        <div className="card px-4 py-1">
          {people.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-[15px] font-semibold truncate">{p.id === meId ? "You" : p.name}</span>
              <select
                className="input"
                style={{ width: "auto", padding: "8px 10px" }}
                aria-label={`${p.name}'s part in this project`}
                value={team[p.id]}
                onChange={(e) => setTeam({ ...team, [p.id]: e.target.value as Role })}
              >
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <p className="field-hint">Entries in a project are visible to the family, whoever adds them.</p>
      </div>
    </FormPage>
  );
}
