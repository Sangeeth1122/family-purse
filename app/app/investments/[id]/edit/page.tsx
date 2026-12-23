import { redirect } from "next/navigation";
import InvestmentForm from "@/components/investment-form";
import { createClient } from "@/lib/supabase/server";
import type { InvestmentOverview } from "@/lib/types";

export default async function EditInvestmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("fp_list_investments");
  const item = (data as InvestmentOverview | null)?.items.find((i) => i.id === id && i.mine);
  if (!item) redirect("/app/investments");
  return <InvestmentForm item={item} />;
}
