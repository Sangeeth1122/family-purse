import CardForm from "@/components/card-form";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";

export default async function NewCardPage() {
  const [me, people] = await Promise.all([getMe(), getPeople()]);
  return <CardForm meId={me.id} members={people.filter((p) => p.id !== me.id)} />;
}
