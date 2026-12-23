import { redirect } from "next/navigation";
import LoanForm from "@/components/loan-form";
import { createClient } from "@/lib/supabase/server";
import type { LoanItem } from "@/lib/types";

export default async function EditLoanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("fp_list_loans");
  const loan = ((data ?? []) as LoanItem[]).find((l) => l.id === id && l.can_edit);
  if (!loan) redirect("/app/loans");
  return <LoanForm loan={loan} members={[]} accounts={[]} />;
}
