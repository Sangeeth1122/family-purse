import Link from "next/link";
import { redirect } from "next/navigation";
import { IconPencil } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { entryRow } from "@/lib/entry-row";
import { formatDate, formatINR } from "@/lib/format";
import { loanTerms, seenBy } from "@/lib/loans";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { LoanItem, Transaction } from "@/lib/types";
import AddEntryButton from "@/components/add-entry-button";
import RemoveButton from "@/components/remove-button";
import RpcButton from "@/components/rpc-button";
import TransactionRow from "@/components/transaction-row";
import WriteOffLoanButton from "@/components/write-off-loan-button";
import { Line, Meter, ScreenHead } from "@/components/ui";

export default async function LoanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, loansRes, entriesRes, catsRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.rpc("fp_list_loans"),
    supabase
      .from("transactions")
      .select("*")
      .eq("linked_loan_id", id)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("categories").select("id, name, color"),
  ]);
  if (loansRes.error || entriesRes.error)
    throw failed("loans/[id]", "Could not load this loan.", loansRes, entriesRes);

  const loan = ((loansRes.data ?? []) as LoanItem[]).find((l) => l.id === id);
  if (!loan) redirect("/app/loans");
  const entries = (entriesRes.data ?? []) as Transaction[];
  const payments = entries.filter((t) => t.kind === "pl" || t.type === "loan_repayment");
  const names = { meId: me.id, users: people, categories: catsRes.data ?? [], loans: [loan] };
  const { taken, other } = seenBy(loan, me.id);
  const returned = loan.principal_amount - loan.left;

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={other} back="/app/loans">
        {loan.can_edit && loan.status === "active" && (
          <Link href={`/app/loans/${id}/edit`} className="icon-btn" aria-label="Edit loan">
            <IconPencil size={18} />
          </Link>
        )}
      </ScreenHead>

      <div className="card mx-5 p-4">
        <div className="text-[13.5px] font-semibold t-secondary mb-1.5">
          {loan.status === "closed" ? "Settled" : taken ? "Left to pay back" : "Left to come back"}
        </div>
        <div className="text-[28px] font-semibold num mb-3">{formatINR(loan.left)}</div>
        <Meter value={returned} max={loan.principal_amount} />
        <div className="mt-2.5">
          <Line k={taken ? "Borrowed" : "Lent"} v={formatINR(loan.principal_amount)} />
          <Line k="Paid back" v={formatINR(loan.repayment_total)} />
          {returned > loan.repayment_total && (
            <Line k="Written off" v={formatINR(returned - loan.repayment_total)} />
          )}
          {loan.interest_total > 0 && (
            <Line k={taken ? "Interest paid" : "Interest received"} v={formatINR(loan.interest_total)} />
          )}
          <Line k="Terms" v={loanTerms(loan)} />
          {loan.style === "emi" && loan.interest_rate != null && <Line k="Interest rate" v={`${loan.interest_rate}% a year`} />}
          <Line k="Started" v={formatDate(loan.start_date)} />
          {loan.due_date && <Line k="Ends" v={formatDate(loan.due_date)} />}
        </div>
        {loan.note && <p className="text-[13.5px] font-medium t-secondary mt-2 leading-relaxed">{loan.note}</p>}
      </div>

      {loan.status === "active" && (
        <div className="px-5 mt-3">
          <AddEntryButton prefill={{ loanId: id }}>
            {taken ? "Record a payment" : "Record money received"}
          </AddEntryButton>
        </div>
      )}

      <div className="section-label">Payments</div>
      <div className="px-5 flex flex-col gap-2">
        {payments.length === 0 && <p className="text-[14px] font-semibold t-tertiary">Nothing yet.</p>}
        {payments.map((t) => (
          <TransactionRow key={t.id} t={entryRow(t, names)} sign={t.type === "loan_repayment" ? (taken ? "out" : "in") : "auto"} />
        ))}
      </div>

      {loan.can_edit && (
        <div className="px-5 mt-8 flex flex-col gap-2.5">
          {loan.status === "closed" ? (
            loan.left > 0 && (
              <RpcButton fn="fp_reopen_loan" args={{ p_id: id }}>
                Reopen loan
              </RpcButton>
            )
          ) : (
            <>
              {loan.left > 0 && payments.length > 0 && <WriteOffLoanButton loanId={id} left={loan.left} taken={taken} />}
              <RemoveButton
                fn="fp_delete_loan"
                args={{ p_id: id }}
                label={payments.length > 0 ? "Mark as settled" : "Delete loan"}
                title={payments.length > 0 ? "Mark this loan as settled?" : "Delete this loan?"}
                action={payments.length > 0 ? "Settle" : "Delete"}
                then="/app/loans"
              >
                {payments.length > 0
                  ? "It moves to Settled and stops reminding you. Its payments stay in your entries."
                  : "The loan and its first money movement are removed. This cannot be undone."}
              </RemoveButton>
            </>
          )}
        </div>
      )}
    </div>
  );
}
