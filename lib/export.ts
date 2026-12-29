import { createClient } from "@/lib/supabase/client";
import { downloadCSV } from "@/lib/csv";
import { todayInIndia } from "@/lib/format";
import type { AccountItem, Transaction } from "@/lib/types";
import { TYPE_LABEL } from "@/lib/entry-row";

/** Every entry this person can see, as a spreadsheet file. */
export async function downloadEntries(): Promise<void> {
  const supabase = createClient();
  const rows: Transaction[] = [];
  for (let start = 0; ; start += 1000) {
    const res = await supabase
      .from("transactions")
      .select("*")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(start, start + 999);
    if (res.error) return window.alert("Could not download your entries. Try again.");
    rows.push(...((res.data ?? []) as Transaction[]));
    if ((res.data ?? []).length < 1000) break;
  }
  const [cats, users, accounts] = await Promise.all([
    supabase.from("categories").select("id, name, essential"),
    supabase.from("users").select("id, name"),
    supabase.rpc("fp_list_accounts"),
  ]);
  const category = new Map((cats.data ?? []).map((c) => [c.id, c]));
  const person = new Map((users.data ?? []).map((u) => [u.id, u.name]));
  const account = new Map(((accounts.data ?? []) as AccountItem[]).map((a) => [a.id, a.name]));

  downloadCSV(
    `family-purse-${todayInIndia()}.csv`,
    ["Date", "Type", "Amount", "Direction", "Category", "Spend type", "Essential", "Account", "To account", "Note", "Added by"],
    rows.map((t) => {
      const c = t.category_id ? category.get(t.category_id) : undefined;
      return [
        t.date,
        TYPE_LABEL[t.type],
        t.amount,
        t.type === "transfer" && !t.to_account_id ? (t.incoming ? "In" : "Out") : "",
        c?.name ?? "",
        t.purse === "family" ? "Family" : t.purse === "personal" ? "Personal" : "",
        t.type === "expense" ? ((t.essential ?? c?.essential ?? true) ? "Essential" : "Non-essential") : "",
        t.account_id ? (account.get(t.account_id) ?? "") : "",
        t.to_account_id ? (account.get(t.to_account_id) ?? "") : "",
        t.note === "Family transfer mirror" ? "" : (t.note ?? ""),
        person.get(t.created_by) ?? "",
      ];
    }),
  );
}
