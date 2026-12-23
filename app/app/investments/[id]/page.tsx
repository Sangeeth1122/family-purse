import Link from "next/link";
import { redirect } from "next/navigation";
import { IconPencil } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { ordinalDay } from "@/lib/bills";
import { entryRow } from "@/lib/entry-row";
import { formatDate, formatDayMonth, formatINR } from "@/lib/format";
import { kindLabel } from "@/lib/investments";
import { failed } from "@/lib/log-supabase-error";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { InvestmentOverview, Transaction } from "@/lib/types";
import AddEntryButton from "@/components/add-entry-button";
import RemoveButton from "@/components/remove-button";
import RpcButton from "@/components/rpc-button";
import TransactionRow from "@/components/transaction-row";
import { Line, ScreenHead } from "@/components/ui";

export default async function InvestmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, listRes, entriesRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.rpc("fp_list_investments"),
    supabase
      .from("transactions")
      .select("*")
      .eq("investment_id", id)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  if (listRes.error || entriesRes.error)
    throw failed("investments/[id]", "Could not load this investment.", listRes, entriesRes);
  const item = (listRes.data as InvestmentOverview).items.find((i) => i.id === id);
  if (!item) redirect("/app/investments");
  const entries = (entriesRes.data ?? []) as Transaction[];
  const names = { meId: me.id, users: people, categories: [], investments: [item] };

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={item.name} back="/app/investments">
        {item.mine && item.status === "active" && (
          <Link href={`/app/investments/${id}/edit`} className="icon-btn" aria-label="Edit investment">
            <IconPencil size={18} />
          </Link>
        )}
      </ScreenHead>

      <div className="card mx-5 p-4">
        <div className="text-[13.5px] font-semibold t-secondary mb-1.5">Put in so far</div>
        <div className="text-[28px] font-semibold num mb-2">{formatINR(item.total)}</div>
        <Line k="This month" v={formatINR(item.this_month)} />
        <Line k="Type" v={kindLabel(item.kind)} />
        {item.grams > 0 && <Line k="Weight" v={`${item.grams} g`} />}
        {item.monthly_amount != null && (
          <Line
            k="Every month"
            v={`${formatINR(item.monthly_amount)}${item.due_day ? `, on the ${ordinalDay(item.due_day)}` : ""}`}
          />
        )}
        {item.maturity_date && <Line k="Matures" v={formatDate(item.maturity_date)} />}
        <Line k="Held by" v={item.mine ? (item.shared ? "You" : "You, only you see it") : item.owner_name} />
        {item.note && <p className="text-[13.5px] font-medium t-secondary mt-2 leading-relaxed">{item.note}</p>}
      </div>

      {item.mine && item.status === "active" && (
        <div className="px-5 mt-3">
          <AddEntryButton prefill={{ investmentId: id }}>Put money in, or take it out</AddEntryButton>
        </div>
      )}

      <div className="section-label">Entries</div>
      <div className="px-5 flex flex-col gap-2">
        {entries.length === 0 && <p className="text-[14px] font-semibold t-tertiary">Nothing yet.</p>}
        {entries.map((t) => (
          <TransactionRow
            key={t.id}
            t={{
              ...entryRow(t, names),
              subtitle: [formatDayMonth(t.date), t.grams ? `${t.grams} g` : null].filter(Boolean).join(" · "),
            }}
            // Putting money in is not a loss, so neither side is coloured as one.
            sign={t.incoming ? "in" : "neutral"}
          />
        ))}
      </div>

      {item.mine && (
        <div className="px-5 mt-8">
          {item.status === "closed" ? (
            <RpcButton fn="fp_save_investment" args={{ p_id: id, p_payload: { status: "active" } }}>
              Reopen
            </RpcButton>
          ) : (
            <RemoveButton
              fn="fp_remove_investment"
              args={{ p_id: id }}
              label={entries.length > 0 ? "Close investment" : "Delete investment"}
              title={entries.length > 0 ? "Close this investment?" : "Delete this investment?"}
              action={entries.length > 0 ? "Close" : "Delete"}
              then="/app/investments"
            >
              {entries.length > 0
                ? "Use this when it has matured or you have sold it. Its entries stay, and you can reopen it."
                : "Nothing has been recorded on it."}
            </RemoveButton>
          )}
        </div>
      )}
    </div>
  );
}
