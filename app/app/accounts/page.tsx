import Link from "next/link";
import { redirect } from "next/navigation";
import { IconArrowLeft, IconBuildingBank, IconCash, IconWallet } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { logSupabaseError } from "@/lib/log-supabase-error";
import { formatINR } from "@/lib/format";
import { accountBalances, round2 } from "@/lib/balances";
import type { Account, Transaction, UserRow } from "@/lib/types";
import { AddAccountButton } from "@/components/add-account-sheet";

function typeIcon(type: string) {
  if (type === "cash") return <IconCash size={17} />;
  if (type === "wallet") return <IconWallet size={17} />;
  return <IconBuildingBank size={17} />;
}

function typeLabel(type: string) {
  if (type === "cash") return "Cash in hand";
  if (type === "savings") return "Savings";
  if (type === "wallet") return "Digital wallet";
  return "Bank account";
}

export default async function AccountsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [accountsRes, txnsRes, membersRes] = await Promise.all([
    supabase.from("accounts").select("*").order("created_at"),
    supabase.from("transactions").select("*"),
    supabase.from("users").select("*").order("name"),
  ]);

  logSupabaseError("accounts", accountsRes.error);
  logSupabaseError("accounts/transactions", txnsRes.error);

  const accounts = (accountsRes.data ?? []) as Account[];
  const txns = (txnsRes.data ?? []) as Transaction[];
  const members = (membersRes.data ?? []) as UserRow[];
  const memberName = (id: string | null) =>
    members.find((m) => m.id === id)?.name ?? "Family account";

  const balances = accountBalances(accounts, txns);
  const totalBalance = round2(
    [...balances.values()].reduce((s, v) => s + v, 0),
  );

  return (
    <div className="min-h-screen pb-24">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <div className="flex items-center gap-3">
          <Link href="/app/dashboard" className="icon-btn" aria-label="Back">
            <IconArrowLeft size={18} stroke={1.8} />
          </Link>
          <h1 className="text-[19px] font-bold">Accounts</h1>
        </div>
        <AddAccountButton />
      </div>

      {accounts.length === 0 ? (
        <div className="card mx-5 p-6 text-center">
          <IconBuildingBank size={22} className="mx-auto mb-3 t-tertiary" />
          <p className="text-[15px] font-bold mb-1">No accounts added yet</p>
          <p className="text-[14px] font-semibold t-secondary leading-relaxed">
            Add your bank accounts, savings, and cash in hand to track the family&apos;s liquid balances in one place.
          </p>
        </div>
      ) : (
        <>
          <div className="card mx-5 p-4">
            <div className="text-[13.5px] font-semibold t-secondary mb-1.5">
              Total liquid balance
            </div>
            <div className={`text-[28px] font-semibold num ${totalBalance < 0 ? "t-red" : ""}`}>
              {formatINR(totalBalance)}
            </div>
            <div className="text-[12.5px] font-semibold t-tertiary mt-1.5">
              Across {accounts.length} {accounts.length === 1 ? "account" : "accounts"}
            </div>
          </div>

          <div className="px-5 pt-3.5 flex flex-col gap-2.5">
            {accounts.map((a) => {
              const bal = balances.get(a.id) ?? a.opening_balance;
              return (
                <div key={a.id} className="card p-3.5 block">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-[38px] h-[38px] rounded-[10px] flex items-center justify-center shrink-0"
                        style={{ background: "rgba(0,0,0,0.04)" }}
                      >
                        {typeIcon(a.type)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[15px] font-semibold truncate">{a.name}</span>
                          {a.status === "closed" && <span className="badge neutral">Closed</span>}
                        </div>
                        <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">
                          {typeLabel(a.type)}
                          {a.user_id !== user.id ? ` · ${memberName(a.user_id)}` : ""}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-[16px] font-bold num shrink-0 ${
                        bal < 0 ? "t-red" : "t-primary"
                      }`}
                    >
                      {formatINR(bal)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <p className="px-5 pt-4 text-[13px] font-medium t-tertiary leading-relaxed">
        A balance is always worked out from the account&apos;s opening balance and every
        transaction tagged to it — nothing is typed in by hand.
      </p>
    </div>
  );
}
