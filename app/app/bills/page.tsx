import Link from "next/link";
import { redirect } from "next/navigation";
import { IconArrowLeft, IconReceipt } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { logSupabaseError } from "@/lib/log-supabase-error";
import { formatINR } from "@/lib/format";
import { loggedThisMonth, ordinalDay } from "@/lib/bills";
import type { Category, RecurringBill } from "@/lib/types";
import { AddBillButton } from "@/components/add-bill-sheet";
import LogBillButton from "@/components/log-bill-button";

export default async function BillsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [billsRes, catsRes] = await Promise.all([
    supabase.from("recurring_bills").select("*").order("due_day"),
    supabase.from("categories").select("*").order("sort_order"),
  ]);
  logSupabaseError("bills", billsRes.error);
  logSupabaseError("bills/categories", catsRes.error);

  const bills = (billsRes.data ?? []) as RecurringBill[];
  const categories = (catsRes.data ?? []) as Category[];
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "Others";

  const today = new Date();
  const active = bills.filter((b) => b.active);
  const monthTotal = active.reduce((s, b) => s + b.amount, 0);

  return (
    <div className="min-h-screen pb-24">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <div className="flex items-center gap-3">
          <Link href="/app/dashboard" className="icon-btn" aria-label="Back">
            <IconArrowLeft size={18} stroke={1.8} />
          </Link>
          <h1 className="text-[17px] font-bold">Bills</h1>
        </div>
        <AddBillButton categories={categories} />
      </div>

      {active.length === 0 ? (
        <div className="card mx-5 p-6 text-center">
          <IconReceipt size={22} className="mx-auto mb-3 t-tertiary" />
          <p className="text-[13.5px] font-bold mb-1">No bills yet</p>
          <p className="text-[12.5px] font-semibold t-secondary leading-relaxed">
            Rent, EMIs, school fees and subscriptions are the same number every month.
            Add them once and confirm each one with a single tap when it goes out.
          </p>
        </div>
      ) : (
        <>
          <div className="card mx-5 p-4">
            <div className="text-[12px] font-semibold t-secondary mb-1.5">
              Every month, before anything else
            </div>
            <div className="text-[26px] font-semibold num">{formatINR(monthTotal)}</div>
            <div className="text-[11px] font-semibold t-tertiary mt-1.5">
              Across {active.length} {active.length === 1 ? "bill" : "bills"}
            </div>
          </div>

          <div className="px-5 pt-3.5 flex flex-col gap-2.5">
            {active.map((b) => {
              const done = loggedThisMonth(b.last_logged_on, today);
              return (
                <div key={b.id} className="card p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold truncate">{b.name}</span>
                        <span className="badge neutral">
                          {b.purse === "family" ? "Family" : "Personal"}
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold t-tertiary mt-0.5">
                        {formatINR(b.amount)} · due the {ordinalDay(b.due_day)} · {catName(b.category_id)}
                      </div>
                    </div>
                    {done ? (
                      <span className="badge neutral shrink-0">Logged</span>
                    ) : (
                      <LogBillButton billId={b.id} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <p className="px-5 pt-4 text-[11.5px] font-medium t-tertiary leading-relaxed">
        Confirming a bill records a spend for its amount on today&apos;s date. Each bill can
        only be logged once in a month, so a second tap cannot double it.
      </p>
    </div>
  );
}
