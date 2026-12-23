import ProjectForm from "@/components/project-form";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";

export default async function NewProjectPage() {
  const [me, people] = await Promise.all([getMe(), getPeople()]);
  return <ProjectForm people={people} meId={me.id} />;
}
