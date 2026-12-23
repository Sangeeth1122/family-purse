import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { entryDirection, entryRow, TYPE_LABEL } from "@/lib/entry-row";
import { dateInIndia, formatFullDate, formatINR } from "@/lib/format";
import { failed } from "@/lib/log-supabase-error";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { AccountItem, CardItem, LoanItem, Transaction } from "@/lib/types";
import TransactionDetailView from "@/components/transaction-detail-view";

const REASON = { moving: "Just moving money", shared: "Shared cost", paying_back: "Paying back" } as const;

export default async function TransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, txnRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.from("transactions").select("*").eq("id", id).maybeSingle(),
  ]);
  if (txnRes.error) throw failed("transactions/[id]", "Could not load this entry.", txnRes);
  const t = txnRes.data as Transaction | null;
  if (!t) notFound();

  // Only the names this entry actually points at.
  const nameIn = async (table: string, rowId: string | null | undefined) =>
    rowId
      ? (((await supabase.from(table).select("name").eq("id", rowId).maybeSingle()).data as { name: string } | null)
          ?.name ?? null)
      : null;
  const listed = async <T,>(fn: string, needed: boolean): Promise<T[]> =>
    needed ? (((await supabase.rpc(fn)).data ?? []) as T[]) : [];
  const [categoryRes, project, budget, source, investment, cards, accounts, loans] = await Promise.all([
    t.category_id
      ? supabase.from("categories").select("name, essential").eq("id", t.category_id).maybeSingle()
      : null,
    nameIn("projects", t.scope_type === "project" ? t.scope_id : null),
    nameIn("budgets", t.budget_id),
    nameIn("income_sources", t.income_source_id),
    nameIn("investments", t.investment_id),
    listed<CardItem>("fp_list_cards", !!t.card_id),
    listed<AccountItem>("fp_list_accounts", !!(t.account_id || t.to_account_id)),
    listed<LoanItem>("fp_list_loans", !!t.linked_loan_id),
  ]);
  const cat = categoryRes?.data as { name: string; essential: boolean } | null | undefined;
  const category = cat?.name ?? null;
  const person = (uid: string | null | undefined) =>
    uid ? (uid === me.id ? "You" : (people.find((p) => p.id === uid)?.name ?? "Family member")) : null;
  const account = (aid: string | null | undefined) => accounts.find((a) => a.id === aid)?.name ?? null;
  const loan = loans.find((l) => l.id === t.linked_loan_id);
  const card = cards.find((c) => c.id === t.card_id);
  const spend = t.kind === "pl" && (t.type === "expense" || t.type === "interest_expense");

  const facts: [string, string | null][] = [
    ["Category", category],
    ["Counts in", project ? `Project, ${project}` : t.budget_id ? `Budget, ${budget ?? "a specific budget"}` : null],
    ["Spend type", project || t.budget_id || !t.purse ? null : t.purse === "family" ? "Family" : "Personal"],
    ["Income from", source],
    [t.incoming ? "From" : "To", t.type === "transfer" ? person(t.counterparty_user_id) : null],
    ["Reason", t.transfer_reason && t.counterparty_user_id ? REASON[t.transfer_reason] : null],
    ["Card", card ? card.name + (card.mine ? "" : ` (${card.owner_name})`) : null],
    [
      t.to_account_id ? "From account" : "Account",
      t.account_id ? (account(t.account_id) ?? "An account you cannot see") : null,
    ],
    ["To account", t.to_account_id ? (account(t.to_account_id) ?? "An account you cannot see") : null],
    ["Loan", loan?.with_name ?? null],
    ["Investment", t.investment_id ? (investment ?? "An investment") : null],
    ["Weight", t.grams ? `${t.grams} g` : null],
    ["Covered for", t.covered_for ? `${person(t.covered_for)}, ${formatINR(t.covered_amount ?? 0)}` : null],
    ["Date", formatFullDate(t.date)],
    ["Added by", person(t.created_by)],
    [
      "Last changed",
      t.updated_by ? `${formatFullDate(dateInIndia(new Date(t.updated_at!)))} by ${person(t.updated_by)}` : null,
    ],
  ];

  const loanItself = t.type === "transfer" && !!t.linked_loan_id;
  return (
    <TransactionDetailView
      txn={t}
      title={entryRow(t, { meId: me.id, users: people, categories: category ? [{ id: t.category_id!, name: category, color: "" }] : [], loans }).note!}
      kind={t.to_account_id ? "Between accounts" : TYPE_LABEL[t.type]}
      categoryName={category}
      direction={entryDirection(t, loans)}
      facts={facts.filter((f): f is [string, string] => !!f[1])}
      canChange={(t.created_by === me.id || me.role === "admin") && !loanItself}
      canSplit={t.created_by === me.id && t.kind === "pl" && !t.covered_for && t.amount > 1 && category !== "Balance Write-off"}
      paired={!!t.transfer_group_id}
      loanHref={loanItself ? `/app/loans/${t.linked_loan_id}` : null}
      isSpend={spend}
      categoryEssential={spend && category !== "Balance Write-off" ? (cat?.essential ?? true) : null}
    />
  );
}
