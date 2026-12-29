import Link from "next/link";
import { redirect } from "next/navigation";
import { IconPencil } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { entryDirection, entryRow } from "@/lib/entry-row";
import { formatINR } from "@/lib/format";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { AccountItem, Loan, Transaction } from "@/lib/types";
import RemoveButton from "@/components/remove-button";
import RpcButton from "@/components/rpc-button";
import TransactionRow from "@/components/transaction-row";
import { ScreenHead } from "@/components/ui";

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, accountsRes, entriesRes, catsRes, loansRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.rpc("fp_list_accounts"),
    supabase
      .from("transactions")
      .select("*")
      .or(`account_id.eq.${id},to_account_id.eq.${id}`)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("categories").select("id, name, color"),
    supabase.from("loans").select("id, direction"),
  ]);
  if (accountsRes.error || entriesRes.error)
    throw failed("accounts/[id]", "Could not load this account.", accountsRes, entriesRes);

  const account = ((accountsRes.data ?? []) as AccountItem[]).find((a) => a.id === id && !a.lent);
  if (!account) redirect("/app/accounts");
  const entries = (entriesRes.data ?? []) as Transaction[];
  const loans = (loansRes.data ?? []) as Pick<Loan, "id" | "direction">[];
  const names = { meId: me.id, users: people, categories: catsRes.data ?? [], loans };

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={account.name} back="/app/accounts">
        {account.mine && (
          <Link href={`/app/accounts/${id}/edit`} className="icon-btn" aria-label="Edit account">
            <IconPencil size={18} />
          </Link>
        )}
      </ScreenHead>

      <div className="card mx-5 p-4">
        <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Balance</div>
        <div className={`text-[28px] font-semibold num ${(account.balance ?? 0) < 0 ? "t-red" : ""}`}>
          {account.balance === null ? "Not set yet" : formatINR(account.balance)}
        </div>
        <div className="text-[13px] font-semibold t-tertiary mt-1.5">
          {account.shared ? `Family account, ${account.mine ? "yours" : account.owner_name}` : "Personal account"}
          {account.status === "closed" ? " · closed" : ""}
        </div>
      </div>

      <div className="section-label">Latest entries</div>
      <div className="px-5 flex flex-col gap-2">
        {entries.length === 0 && <p className="text-[14px] font-semibold t-tertiary">Nothing yet.</p>}
        {entries.map((t) => {
          // Seen from this account, a move between accounts has a direction.
          const d = t.to_account_id ? (t.to_account_id === id ? "in" : "out") : entryDirection(t, loans);
          return <TransactionRow key={t.id} t={entryRow(t, names)} sign={d} />;
        })}
      </div>
      {!account.mine && (
        <p className="px-5 pt-3 text-[13px] font-medium t-tertiary leading-relaxed">
          Personal spends other people made from this account are in the balance but not listed.
        </p>
      )}

      {account.mine && (
        <div className="px-5 mt-8">
          {account.status === "closed" ? (
            <RpcButton fn="fp_update_account" args={{ p_id: id, p_payload: { status: "active" } }}>
              Reopen account
            </RpcButton>
          ) : (
            <RemoveButton
              fn="fp_remove_account"
              args={{ p_id: id }}
              label={entries.length > 0 ? "Close account" : "Delete account"}
              title={entries.length > 0 ? "Close this account?" : "Delete this account?"}
              action={entries.length > 0 ? "Close" : "Delete"}
              then="/app/accounts"
            >
              {entries.length > 0
                ? "It disappears from the add screen. Its entries stay, and you can reopen it."
                : "Nothing has been recorded on it."}
            </RemoveButton>
          )}
        </div>
      )}
    </div>
  );
}
