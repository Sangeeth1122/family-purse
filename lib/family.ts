import type { Loan } from "@/lib/types";
import { round2 } from "@/lib/balances";

export type OpenBalance = {
  amount: number;
  count: number;
};

/**
 * Outstanding balances between this member and the family (family-member
 * loans only — transactions between the family and outsiders are external
 * counterparties, not family members). Drives the settle-first guard rail
 * before a member can be removed.
 */
export function memberOpenBalance(loans: Loan[], memberId: string): OpenBalance {
  let amount = 0;
  let count = 0;
  for (const l of loans) {
    if (l.counterparty_user_id !== memberId) continue;
    const outstanding = round2(l.principal_amount - l.repayment_total);
    if (outstanding > 0) {
      amount += outstanding;
      count++;
    }
  }
  return { amount: round2(amount), count };
}
