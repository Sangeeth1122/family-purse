import type { Budget } from "@/lib/types";

/** The one-word verdict on a finished month. Under 85% is comfortable, up to
 *  the full amount is on track, anything above is over. */
export function budgetResult(spent: number, total: number): { label: string; good: boolean } {
  const used = total > 0 ? spent / total : 0;
  if (used > 1) return { label: "Overspent", good: false };
  if (used >= 0.85) return { label: "On track", good: true };
  return { label: "Comfortable", good: true };
}

export function budgetKind(b: Pick<Budget, "type" | "specific">): string {
  if (b.specific) return "Specific";
  return b.type === "monthly" ? "Monthly" : "Project";
}
