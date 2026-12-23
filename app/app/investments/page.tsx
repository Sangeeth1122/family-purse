import Link from "next/link";
import { IconPig, IconPlus } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { formatINR } from "@/lib/format";
import { kindLabel } from "@/lib/investments";
import type { InvestmentItem, InvestmentOverview } from "@/lib/types";
import { Empty, Line, Meter, ScreenHead } from "@/components/ui";

export default async function InvestmentsPage() {
  const supabase = await createClient();
  const res = await supabase.rpc("fp_list_investments");
  if (res.error) throw failed("investments", "Could not load investments.", res);
  const { items, members } = res.data as InvestmentOverview;
  const open = items.filter((i) => i.status === "active");
  const closed = items.filter((i) => i.status === "closed");
  const total = members.reduce((s, m) => s + m.total, 0);
  const month = members.reduce((s, m) => s + m.this_month, 0);

  const byKind = new Map<string, number>();
  for (const i of open) byKind.set(kindLabel(i.kind), (byKind.get(kindLabel(i.kind)) ?? 0) + i.total);
  const kinds = [...byKind].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Investments" back="/app/dashboard">
        <Link href="/app/investments/new" className="icon-btn" aria-label="Add investment">
          <IconPlus size={18} />
        </Link>
      </ScreenHead>

      {items.length === 0 && total === 0 ? (
        <Empty icon={<IconPig size={22} />} title="No investments yet">
          Add an SIP, RD, gold or a deposit. Money you put in is kept apart from spending.
        </Empty>
      ) : (
        <>
          <div className="card mx-5 p-4">
            <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Put in so far</div>
            <div className="text-[28px] font-semibold num mb-1.5">{formatINR(total)}</div>
            <Line k="This month" v={formatINR(month)} />
            {members.length > 1 &&
              members.map((m) => <Line key={m.user_id} k={m.name} v={formatINR(m.total)} />)}
          </div>
          {kinds.length > 1 && (
            <div className="card mx-5 mt-2.5 px-4 py-2.5">
              {kinds.map(([k, v]) => (
                <div key={k} className="py-1.5">
                  <div className="flex justify-between gap-3 mb-1.5 text-[14px] font-semibold">
                    <span>{k}</span>
                    <span className="num">{formatINR(v)}</span>
                  </div>
                  <Meter value={v} max={kinds[0][1]} />
                </div>
              ))}
            </div>
          )}
          <List title="Running" items={open} />
          <List title="Closed" items={closed} />
          <p className="px-5 pt-4 text-[13px] font-medium t-tertiary leading-relaxed">
            This is the money put in, not what it is worth today.
          </p>
        </>
      )}
    </div>
  );
}

function List({ title, items }: { title: string; items: InvestmentItem[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <div className="section-label">{title}</div>
      <div className="px-5 flex flex-col gap-2.5">
        {items.map((i) => (
          <Link
            key={i.id}
            href={`/app/investments/${i.id}`}
            className="card p-4 flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="text-[15.5px] font-semibold truncate">{i.name}</div>
              <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">
                {[
                  kindLabel(i.kind),
                  i.mine ? (i.shared ? null : "only you") : i.owner_name,
                  i.grams > 0 ? `${i.grams} g` : null,
                  i.this_month > 0 ? `${formatINR(i.this_month)} this month` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
            <span className="text-[16px] font-bold num shrink-0">{formatINR(i.total)}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
