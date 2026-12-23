import Link from "next/link";
import { IconCreditCard, IconPlus } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { ordinalDay } from "@/lib/bills";
import { formatINR } from "@/lib/format";
import type { CardItem } from "@/lib/types";
import { Empty, ScreenHead } from "@/components/ui";

export default async function CardsPage() {
  const supabase = await createClient();
  const res = await supabase.rpc("fp_list_cards");
  if (res.error) throw failed("cards", "Could not load your cards.", res);
  const cards = (res.data ?? []) as CardItem[];
  const open = cards.filter((c) => c.status === "active");
  const closed = cards.filter((c) => c.status === "closed" && !c.lent);
  const total = open.reduce((s, c) => s + (c.outstanding ?? 0), 0);

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Cards" back="/app/dashboard">
        <Link href="/app/cards/new" className="icon-btn" aria-label="Add card">
          <IconPlus size={18} />
        </Link>
      </ScreenHead>

      {cards.length === 0 ? (
        <Empty icon={<IconCreditCard size={22} />} title="No cards yet">
          Add a credit card to tag spends to it. What you owe is worked out from your entries.
        </Empty>
      ) : (
        <>
          <div className="card mx-5 p-4">
            <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Owed on cards</div>
            <div className="text-[28px] font-semibold num">{formatINR(total)}</div>
          </div>
          <div className="px-5 pt-3.5 flex flex-col gap-2.5">
            {open.map((c) => (
              <CardRow key={c.id} c={c} />
            ))}
          </div>
          {closed.length > 0 && (
            <>
              <div className="section-label">Closed</div>
              <div className="px-5 flex flex-col gap-2.5">
                {closed.map((c) => (
                  <CardRow key={c.id} c={c} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function CardRow({ c }: { c: CardItem }) {
  const sub = [
    c.shared ? "Family" : c.lent ? `${c.owner_name} lets you use it` : "Personal",
    c.shared && !c.mine ? c.owner_name : null,
    c.due_day && !c.lent ? `due the ${ordinalDay(c.due_day)}` : null,
  ].filter(Boolean);
  const body = (
    <>
      <div className="min-w-0">
        <div className="text-[15.5px] font-semibold truncate">{c.name}</div>
        <div className="text-[12.5px] font-semibold t-tertiary mt-0.5">{sub.join(" · ")}</div>
      </div>
      {c.outstanding !== null && (
        <span className={`text-[16px] font-bold num shrink-0 ${c.outstanding > 0 ? "t-red" : c.outstanding < 0 ? "t-green" : ""}`}>
          {c.outstanding < 0 ? `${formatINR(-c.outstanding)} credit` : formatINR(c.outstanding)}
        </span>
      )}
    </>
  );
  const cls = "card p-4 flex items-center justify-between gap-3";
  // A lent card has nothing to open: only its name is yours to see.
  return c.lent ? (
    <div className={cls}>{body}</div>
  ) : (
    <Link href={`/app/cards/${c.id}`} className={cls}>
      {body}
    </Link>
  );
}
