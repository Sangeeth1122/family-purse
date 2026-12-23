import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { monthSpan, todayInIndia } from "@/lib/format";
import { failed } from "@/lib/log-supabase-error";
import { getMe } from "@/lib/session";
import type { Family, MemberPeriod, UserRow } from "@/lib/types";
import FamilyDashboardView from "@/components/family-dashboard-view";

export default async function FamilyPage() {
  const supabase = await createClient();
  const { from, to, label } = monthSpan(todayInIndia().slice(0, 7));
  const me = await getMe();
  const [membersRes, familyRes, periodRes] = await Promise.all([
    supabase.from("users").select("*").order("created_at"),
    supabase.from("families").select("*").eq("id", me.family_id!).maybeSingle(),
    supabase.rpc("fp_family_period", { p_from: from, p_to: to }),
  ]);
  if (membersRes.error || familyRes.error || periodRes.error)
    throw failed("family", "Could not load the family.", membersRes, familyRes, periodRes);
  const family = familyRes.data as Family | null;
  if (!family) redirect("/setup");
  return (
    <FamilyDashboardView
      me={me}
      family={family}
      members={(membersRes.data ?? []) as UserRow[]}
      period={(periodRes.data ?? []) as MemberPeriod[]}
      month={label}
    />
  );
}
