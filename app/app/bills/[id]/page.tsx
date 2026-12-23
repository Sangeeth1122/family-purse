import { redirect } from "next/navigation";
import BillForm from "@/components/bill-form";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import type { RecurringBill } from "@/lib/types";

export default async function EditBillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, billRes, catsRes] = await Promise.all([
    getMe(),
    supabase.from("recurring_bills").select("*").eq("id", id).maybeSingle(),
    supabase.from("categories").select("id, name, color, active").eq("system", false).order("sort_order"),
  ]);
  const bill = billRes.data as RecurringBill | null;
  if (!bill) redirect("/app/bills");
  return (
    <BillForm
      bill={bill}
      meId={me.id}
      familyId={me.family_id!}
      categories={(catsRes.data ?? []).filter((c) => c.active || c.id === bill.category_id)}
    />
  );
}
