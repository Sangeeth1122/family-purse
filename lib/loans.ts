import type { LoanItem, LoanStyle } from "@/lib/types";
import { ordinalDay } from "@/lib/bills";
import { formatINR } from "@/lib/format";

export const LOAN_STYLES: { id: LoanStyle; label: string }[] = [
  { id: "emi", label: "EMI" },
  { id: "interest_only", label: "Interest only" },
  { id: "informal", label: "Informal" },
];

/** "EMI ₹12,000 on the 5th", "Interest 12% a year", "Pay when you can". */
export function loanTerms(l: Pick<LoanItem, "style" | "emi_amount" | "emi_day" | "interest_rate">): string {
  if (l.style === "emi")
    return [
      l.emi_amount ? `EMI ${formatINR(l.emi_amount)}` : "EMI",
      l.emi_day ? `on the ${ordinalDay(l.emi_day)}` : null,
    ]
      .filter(Boolean)
      .join(" ");
  if (l.style === "interest_only") return l.interest_rate ? `Interest ${l.interest_rate}% a year` : "Interest only";
  return "No fixed payments";
}

/** A loan from this person's side: one another member gave you is one you took. */
export function seenBy(l: LoanItem, meId: string): { taken: boolean; other: string } {
  const otherSide = l.counterparty_user_id === meId;
  return { taken: (l.direction === "taken") !== otherSide, other: otherSide ? l.owner_name : l.with_name };
}
