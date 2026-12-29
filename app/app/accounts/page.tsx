import Link from "next/link";
import { IconBuildingBank, IconPlus } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { formatINR } from "@/lib/format";
import type { AccountItem } from "@/lib/types";
import { Empty, ScreenHead } from "@/components/ui";

const TYPE: Record<AccountItem["type"], string> = {
  bank: "Bank",
  savings: "Savings",
  cash: "Cash",
  wallet: "Wallet",
};

export default async function AccountsPage() {
  const supabase = await createClient();
  const res = await supabase.rpc("fp_list_accounts");
  if (res.error) throw failed("accounts", "Could not load your accounts.", res);
  const accounts = (res.data ?? []) as AccountItem[];
  const open = accounts.filter((a) => a.status === "active");
  const closed = accounts.filter((a) => a.status === "closed" && !a.lent);
  // The same figure as Home: your own open accounts, once they have been counted.
  const own = open.filter((a) => a.mine);
  const known = own.some((a) => a.counted_on) || own.every((a) => a.balance !== null);
  const mine = own.reduce((s, a) => s + (a.balance ?? 0), 0);

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Accounts" back="/app/dashboard">
        <Link href="/app/accounts/new" className="icon-btn" aria-label="Add account">
          <IconPlus size={18} />
        </Link>
      </ScreenHead>

      {accounts.length === 0 ? (
        <Empty icon={<IconBuildingBank size={22} />} title="No accounts yet">
          Accounts are optional. Add one if you want to see its balance move with your entries.
        </Empty>
      ) : (
        <>
          <div className="card mx-5 p-4">
            <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Money on hand</div>
            <div className={`text-[28px] font-semibold num ${known && mine < 0 ? "t-red" : ""}`}>
              {known ? formatINR(mine) : "Not set yet"}
            </div>
            <Link href="/app/dashboard?check=1" className="block text-[12.5px] font-semibold t-tertiary mt-1.5 leading-snug">
              The same figure as Home. To set or correct it, do a balance check.
            </Link>
          </div>
          <div className="px-5 pt-3.5 flex flex-col gap-2.5">
            {open.map((a) => (
              <AccountRow key={a.id} a={a} />
            ))}
          </div>
          {closed.length > 0 && (
            <>
              <div className="section-label">Closed</div>
              <div className="px-5 flex flex-col gap-2.5">
                {closed.map((a) => (
                  <AccountRow key={a.id} a={a} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function AccountRow({ a }: { a: AccountItem }) {
  const sub = [
    TYPE[a.type],
    a.shared ? "Family" : a.lent ? `${a.owner_name} lets you use it` : "Personal",
    a.shared && !a.mine ? a.owner_name : null,
  ].filter(Boolean);
  const body = (
    <>
      <div className="min-w-0">
        <div className="text-[15.5px] font-semibold truncate">{a.name}</div>
        <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">{sub.join(" · ")}</div>
      </div>
      {a.balance !== null && (
        <span className={`text-[16px] font-bold num shrink-0 ${a.balance < 0 ? "t-red" : ""}`}>
          {formatINR(a.balance)}
        </span>
      )}
    </>
  );
  const cls = "card p-4 flex items-center justify-between gap-3";
  return a.lent ? (
    <div className={cls}>{body}</div>
  ) : (
    <Link href={`/app/accounts/${a.id}`} className={cls}>
      {body}
    </Link>
  );
}
