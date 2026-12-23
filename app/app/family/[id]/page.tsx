import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { memberOpenBalance } from "@/lib/family";
import { monthSpan, todayInIndia } from "@/lib/format";
import { failed } from "@/lib/log-supabase-error";
import { getMe } from "@/lib/session";
import type { Loan, MemberPeriod, UserRow } from "@/lib/types";
import MemberDetailView from "@/components/member-detail-view";

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { from, to, label } = monthSpan(todayInIndia().slice(0, 7));
  const [me, usersRes, periodRes, familyRes, loansRes, catsRes] = await Promise.all([
    getMe(),
    supabase.from("users").select("*"),
    supabase.rpc("fp_family_period", { p_from: from, p_to: to }),
    supabase.from("families").select("id, name"),
    supabase.from("loans").select("*").eq("counterparty_user_id", id),
    supabase.from("categories").select("id, name, color"),
  ]);
  if (usersRes.error || periodRes.error || loansRes.error)
    throw failed("family/[id]", "Could not load this member.", usersRes, periodRes, loansRes);
  const users = (usersRes.data ?? []) as UserRow[];
  const member = users.find((u) => u.id === id);
  const period = ((periodRes.data ?? []) as MemberPeriod[]).find((p) => p.user_id === id);
  if (!member || !period) redirect("/app/family");

  return (
    <MemberDetailView
      me={me}
      member={member}
      familyName={familyRes.data?.find((f) => f.id === me.family_id)?.name ?? "the family"}
      period={period}
      month={label}
      byCategory={period.family_by_category.map((c) => {
        const cat = catsRes.data?.find((x) => x.id === c.category_id);
        return { id: c.category_id ?? "none", name: cat?.name ?? "Uncategorised", color: cat?.color ?? "#8A867C", amount: c.amount };
      })}
      openBalance={memberOpenBalance((loansRes.data ?? []) as Loan[], id)}
      adminCount={users.filter((u) => u.role === "admin").length}
    />
  );
}
