import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { monthBounds, familySpend } from "@/lib/family";
import { memberSpend, reportTransactions } from "@/lib/report";
import type { Family, Transaction, UserRow } from "@/lib/types";
import FamilyDashboardView from "@/components/family-dashboard-view";

export default async function FamilyPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // "me" is read first so the family lookup can name the family by id.
  // Without the filter this returned every family row the policy allowed,
  // and maybeSingle() then failed once a second family existed.
  const { data: me } = await supabase
    .from("users")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  const meRow = (me ?? null) as UserRow | null;
  if (!meRow?.family_id) redirect("/setup");

  const [membersRes, familyRes, txnsRes] = await Promise.all([
    supabase.from("users").select("*").order("created_at"),
    supabase.from("families").select("*").eq("id", meRow.family_id).maybeSingle(),
    supabase.from("transactions").select("*"),
  ]);

  if (membersRes.error || familyRes.error || txnsRes.error)
    throw failed("family", "Could not load family overview.", membersRes, familyRes, txnsRes);

  const family = (familyRes.data ?? null) as Family | null;
  if (!family) redirect("/setup");

  const members = ((membersRes.data ?? []) as UserRow[]).filter(
    (m) => m.family_id === meRow.family_id,
  );
  const allTxns = (txnsRes.data ?? []) as Transaction[];

  const { from, to } = monthBounds();
  const spend = familySpend(allTxns, from, to);
  const spendByMember = Object.fromEntries(
    memberSpend(reportTransactions(allTxns, from, to)),
  );

  return (
    <FamilyDashboardView
      me={meRow}
      family={family}
      members={members}
      spend={spend}
      memberSpend={spendByMember}
      isAdmin={meRow.role === "admin"}
    />
  );
}