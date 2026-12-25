import type { Category, Loan, Transaction } from "@/lib/types";
import type { TxnRowDatum } from "@/components/transaction-row";
import { formatDayMonth } from "@/lib/format";

export type EntryNames = {
  meId: string;
  users: { id: string; name: string }[];
  categories: Pick<Category, "id" | "name" | "color">[];
  loans?: (Pick<Loan, "id" | "direction"> & { counterparty_name?: string | null })[];
  projects?: { id: string; name: string }[];
  /** Only the ones this person may see; anything else keeps its general name. */
  sources?: { id: string; name: string }[];
  investments?: { id: string; name: string }[];
};

export const TYPE_LABEL: Record<Transaction["type"], string> = {
  expense: "Expense",
  revenue: "Income",
  interest_income: "Interest received",
  interest_expense: "Interest paid",
  card_payment: "Card payment",
  loan_repayment: "Loan payment",
  transfer: "Transfer",
};

/** Which way money went, as far as the entry's own person is concerned. */
export function entryDirection(t: Transaction, loans: Pick<Loan, "id" | "direction">[] = []): "in" | "out" | "neutral" {
  if (t.type === "revenue" || t.type === "interest_income") return "in";
  if (t.type === "expense" || t.type === "interest_expense" || t.type === "card_payment") return "out";
  if (t.to_account_id) return "neutral";
  if (t.linked_loan_id) {
    const given = loans.find((l) => l.id === t.linked_loan_id)?.direction === "given";
    // Lending money out and being repaid run opposite ways.
    return (t.type === "loan_repayment") === given ? "in" : "out";
  }
  return t.incoming ? "in" : "out";
}

/** One entry as a list row. Everything a person needs to recognise it. */
export function entryRow(t: Transaction, n: EntryNames, opts: { date?: boolean } = {}): TxnRowDatum {
  const cat = n.categories.find((c) => c.id === t.category_id) ?? null;
  const user = (id: string | null | undefined) => n.users.find((u) => u.id === id)?.name ?? "Family member";
  const nameIn = (list: { id: string; name: string }[] | undefined, id: string | null | undefined) =>
    list?.find((x) => x.id === id)?.name;
  const loanName = n.loans?.find((l) => l.id === t.linked_loan_id)?.counterparty_name;
  const label = t.to_account_id
    ? "Between accounts"
    : t.investment_id
      ? `${t.incoming ? "Taken out of" : "Put into"} ${nameIn(n.investments, t.investment_id) ?? "an investment"}`
      : t.type === "transfer" && t.counterparty_user_id
        ? `${t.incoming ? "From" : "To"} ${user(t.counterparty_user_id)}`
        : (nameIn(n.sources, t.income_source_id) ?? (loanName ? `${TYPE_LABEL[t.type]}, ${loanName}` : TYPE_LABEL[t.type]));
  // Older transfers carry this as the other side's note. It says nothing.
  const note = t.note === "Family transfer mirror" ? null : t.note;
  const project =
    t.scope_type === "project" ? (n.projects?.find((p) => p.id === t.scope_id)?.name ?? "Project") : null;
  const parts = [
    opts.date === false ? null : formatDayMonth(t.date),
    note ? (cat?.name ?? label) : null,
    project ?? (t.budget_id ? "Budget" : t.purse === "family" ? "Family" : t.purse === "personal" ? "Personal" : null),
    t.created_by === n.meId || t.counterparty_user_id ? null : user(t.created_by),
  ].filter(Boolean);
  return {
    id: t.id,
    amount: t.amount,
    date: t.date,
    note: note ?? (t.linked_loan_id ? label : (cat?.name ?? label)),
    categoryName: cat?.name ?? null,
    categoryColor: cat?.color ?? null,
    type: t.type,
    creatorName: user(t.created_by),
    subtitle: parts.join(" · ") || (t.kind === "settlement" ? "Moved, not spent" : TYPE_LABEL[t.type]),
    direction: entryDirection(t, n.loans),
  };
}

/** Money that passes between two members is stored once for each of them.
 *  Keeps one: your own side when you are in it, otherwise the sender's. */
export function onlyOneSide(rows: Transaction[], meId: string): Transaction[] {
  const mine = new Set(rows.filter((t) => t.scope_id === meId).map((t) => t.transfer_group_id));
  const seen = new Set<string>();
  return rows.filter((t) => {
    const group = t.transfer_group_id;
    if (!group || t.scope_id === meId) return true;
    if (mine.has(group) || t.incoming || seen.has(group)) return false;
    seen.add(group);
    return true;
  });
}

/** Which pot a spend came out of, by the same rule as fp_spend_kind in the
 *  database. Family and Personal are never added together. */
export type Pot = "family" | "personal" | "other";
export function spendPot(
  t: Pick<Transaction, "scope_type" | "budget_id" | "linked_loan_id" | "purse">,
): Pot {
  if (t.scope_type === "project" || t.budget_id || t.linked_loan_id) return "other";
  return t.purse === "family" ? "family" : "personal";
}
