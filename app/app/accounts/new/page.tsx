import AccountForm from "@/components/account-form";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";

export default async function NewAccountPage() {
  const [me, people] = await Promise.all([getMe(), getPeople()]);
  return (
    <AccountForm meId={me.id} familyId={me.family_id!} members={people.filter((p) => p.id !== me.id)} />
  );
}
