import { IconTrash } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { TYPE_LABEL } from "@/lib/entry-row";
import { formatDayMonth, formatINR } from "@/lib/format";
import { failed } from "@/lib/log-supabase-error";
import type { Transaction } from "@/lib/types";
import RpcButton from "@/components/rpc-button";
import { Empty, ScreenHead } from "@/components/ui";

type Deleted = {
  id: string;
  deleted_by: string;
  days_left: number;
  entry: Transaction;
  category: string | null;
};

export default async function DeletedPage() {
  const supabase = await createClient();
  const res = await supabase.rpc("fp_list_deleted");
  if (res.error) throw failed("profile/deleted", "Could not load deleted entries.", res);
  const rows = (res.data ?? []) as Deleted[];
  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Recently deleted" back="/app/profile" />
      {rows.length === 0 ? (
        <Empty icon={<IconTrash size={22} />} title="Nothing here">
          Entries you delete stay here for 30 days.
        </Empty>
      ) : (
        <div className="px-5 flex flex-col gap-2.5">
          {rows.map((r) => (
            <div key={r.id} className="card p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[15px] font-semibold truncate">
                  {r.entry.note ?? r.category ?? TYPE_LABEL[r.entry.type]}
                </div>
                <div className="text-[12.5px] font-semibold t-tertiary mt-0.5 leading-snug">
                  {formatINR(r.entry.amount)} · {formatDayMonth(r.entry.date)} · deleted by {r.deleted_by},{" "}
                  {r.days_left} {r.days_left === 1 ? "day" : "days"} left
                </div>
              </div>
              <div className="shrink-0">
                <RpcButton fn="fp_restore_transaction" args={{ p_id: r.id }} className="chip">
                  Bring back
                </RpcButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
