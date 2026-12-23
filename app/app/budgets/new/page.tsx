"use client";

import { useRouter } from "next/navigation";
import AddBudgetSheet from "@/components/add-budget-sheet";

/**
 * Creating a budget is a full screen, not a pop-up sheet. It is the longest
 * form in the app — type, name, amount, month and a row per category — and
 * as a sheet it had to be sized against the keyboard and scrolled inside
 * itself, which locked up on a phone. A screen scrolls the way the rest of
 * the app scrolls, and Back is the phone's own gesture.
 */
export default function NewBudgetPage() {
  const router = useRouter();
  return (
    <AddBudgetSheet variant="page" open onClose={() => router.push("/app/budgets")} />
  );
}
