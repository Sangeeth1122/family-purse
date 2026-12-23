import LoanForm from "@/components/loan-form";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { AccountItem } from "@/lib/types";

export default async function NewLoanPage() {
  const supabase = await createClient();
  const [me, people, accountsRes] = await Promise.all([getMe(), getPeople(), supabase.rpc("fp_list_accounts")]);
  const accounts = ((accountsRes.data ?? []) as AccountItem[]).filter((a) => a.status === "active");
  return <LoanForm members={people.filter((p) => p.id !== me.id)} accounts={accounts} />;
}
