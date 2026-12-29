import Link from "next/link";
import { IconPlus, IconReceipt } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { ordinalDay } from "@/lib/bills";
import { formatINR, todayInIndia } from "@/lib/format";
import { failed } from "@/lib/log-supabase-error";
import { getMe } from "@/lib/session";
import type { RecurringBill } from "@/lib/types";
import LogBillButton from "@/components/log-bill-button";
import { Empty, ScreenHead } from "@/components/ui";

export default async function BillsPage() {
  const supabase = await createClient();
  const [me, billsRes] = await Promise.all([
    getMe(),
    supabase.from("recurring_bills").select("*").order("due_day"),
  ]);
  if (billsRes.error) throw failed("bills", "Could not load your bills.", billsRes);
  const bills = (billsRes.data ?? []) as RecurringBill[];
  const active = bills.filter((b) => b.active);
  const off = bills.filter((b) => !b.active);
  const month = todayInIndia().slice(0, 7);

  const row = (b: RecurringBill) => {
    const text = (
      <>
        <span className="flex items-center gap-2">
          <span className="text-[15px] font-semibold truncate">{b.name}</span>
          <span className="badge neutral">{b.purse === "family" ? "Family" : "Personal"}</span>
        </span>
        <span className="block text-[12.5px] font-semibold t-tertiary mt-0.5">
          {formatINR(b.amount)} · due the {ordinalDay(b.due_day)}
        </span>
      </>
    );
    const mayChange = b.created_by === me.id || me.role === "admin";
    return (
      <div key={b.id} className="card p-3.5 flex items-center justify-between gap-3">
        {mayChange ? (
          <Link href={`/app/bills/${b.id}`} className="min-w-0 flex-1">
            {text}
          </Link>
        ) : (
          <div className="min-w-0 flex-1">{text}</div>
        )}
        {b.active &&
          (b.last_logged_on?.slice(0, 7) === month ? (
            <span className="badge neutral shrink-0">Logged</span>
          ) : (
            <LogBillButton billId={b.id} amount={b.amount} />
          ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Bills" back="/app/dashboard">
        <Link href="/app/bills/new" className="icon-btn" aria-label="Add bill">
          <IconPlus size={18} />
        </Link>
      </ScreenHead>
      {bills.length === 0 ? (
        <Empty icon={<IconReceipt size={22} />} title="No bills yet">
          Add rent, school fees and subscriptions once, then confirm each with a tap when it goes out.
        </Empty>
      ) : (
        <>
          <div className="card mx-5 p-4">
            <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Every month</div>
            <div className="text-[28px] font-semibold num">
              {formatINR(active.reduce((s, b) => s + b.amount, 0))}
            </div>
          </div>
          <div className="px-5 pt-3.5 flex flex-col gap-2.5">{active.map(row)}</div>
          {off.length > 0 && (
            <>
              <div className="section-label">Switched off</div>
              <div className="px-5 flex flex-col gap-2.5">{off.map(row)}</div>
            </>
          )}
          <p className="px-5 pt-4 text-[13px] font-medium t-tertiary leading-relaxed">
            Tap a bill to change it. Log it records the spend, once a month, with the date and account you pick.
          </p>
        </>
      )}
    </div>
  );
}
