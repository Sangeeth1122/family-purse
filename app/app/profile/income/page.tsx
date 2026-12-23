import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { getMe } from "@/lib/session";
import type { IncomeSource } from "@/lib/types";
import IncomeSources from "@/components/income-sources";
import { ScreenHead } from "@/components/ui";

export default async function IncomeSourcesPage() {
  const supabase = await createClient();
  const [me, res] = await Promise.all([getMe(), supabase.rpc("fp_my_income_sources")]);
  if (res.error) throw failed("profile/income", "Could not load your income sources.", res);
  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Income sources" back="/app/profile" />
      <IncomeSources sources={(res.data ?? []) as IncomeSource[]} meId={me.id} familyId={me.family_id!} />
    </div>
  );
}
