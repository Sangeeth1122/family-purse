import Link from "next/link";
import { formatINR } from "@/lib/format";
import { ordinalDay } from "@/lib/bills";
import type { RecurringBill } from "@/lib/types";
import LogBillButton from "@/components/log-bill-button";

/** Bills that are due and not yet confirmed this month, with one tap to log
 *  each. Shown on the dashboard because a bill nobody records is the largest
 *  single thing missing from a month's figures. */
export default function BillsDueCard({ bills }: { bills: RecurringBill[] }) {
  if (bills.length === 0) return null;

  return (
    <div className="card p-3.5 mb-2.5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[13.5px] font-semibold t-secondary">Due, not yet recorded</span>
        <Link href="/app/bills" className="text-[12.5px] font-semibold t-secondary">
          All bills
        </Link>
      </div>
      <div className="flex flex-col gap-2">
        {bills.slice(0, 4).map((b) => (
          <div key={b.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold truncate">{b.name}</div>
              <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">
                {formatINR(b.amount)} · was due the {ordinalDay(b.due_day)}
              </div>
            </div>
            <LogBillButton billId={b.id} />
          </div>
        ))}
      </div>
    </div>
  );
}
