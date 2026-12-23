import { redirect } from "next/navigation";
import AccountForm from "@/components/account-form";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { AccountItem } from "@/lib/types";

export default async function EditAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, accountsRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.rpc("fp_list_accounts"),
  ]);
  const account = ((accountsRes.data ?? []) as AccountItem[]).find((a) => a.id === id && a.mine);
  if (!account) redirect("/app/accounts");
  return (
    <AccountForm
      account={account}
      meId={me.id}
      familyId={me.family_id!}
      members={people.filter((p) => p.id !== me.id)}
    />
  );
}
