import BillForm from "@/components/bill-form";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export default async function NewBillPage() {
  const supabase = await createClient();
  const [me, catsRes] = await Promise.all([
    getMe(),
    supabase.from("categories").select("id, name, color").eq("system", false).eq("active", true).order("sort_order"),
  ]);
  return <BillForm meId={me.id} familyId={me.family_id!} categories={catsRes.data ?? []} />;
}
