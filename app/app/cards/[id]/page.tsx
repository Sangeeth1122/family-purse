import Link from "next/link";
import { redirect } from "next/navigation";
import { IconEyeOff, IconPencil } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { ordinalDay } from "@/lib/bills";
import { entryRow } from "@/lib/entry-row";
import { formatDayMonth, formatINR, todayInIndia } from "@/lib/format";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { CardItem, Transaction } from "@/lib/types";
import AddEntryButton from "@/components/add-entry-button";
import AdjustCardButton from "@/components/adjust-card-button";
import RemoveButton from "@/components/remove-button";
import RpcButton from "@/components/rpc-button";
import TransactionRow from "@/components/transaction-row";
import { ScreenHead } from "@/components/ui";

type HiddenEntry = { id: string; hidden: true; amount: number; date: string; created_by: string };
type CardEntry = HiddenEntry | (Transaction & { hidden: false });

export default async function CardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, cardsRes, entriesRes, catsRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.rpc("fp_list_cards"),
    supabase.rpc("fp_card_entries", { p_card: id }),
    supabase.from("categories").select("id, name, color"),
  ]);
  if (cardsRes.error || entriesRes.error)
    throw failed("cards/[id]", "Could not load this card.", cardsRes, entriesRes);

  const card = ((cardsRes.data ?? []) as CardItem[]).find((c) => c.id === id && !c.lent);
  if (!card) redirect("/app/cards");
  const entries = (entriesRes.data ?? []) as CardEntry[];
  const owed = card.outstanding ?? 0;
  const names = { meId: me.id, users: people, categories: catsRes.data ?? [] };
  const nameOf = (uid: string) => people.find((p) => p.id === uid)?.name ?? "Family member";

  // What each person put on it this month, when more than one person did.
  const month = todayInIndia().slice(0, 7);
  const byPerson = new Map<string, number>();
  for (const e of entries) {
    const spend = e.hidden || (e.kind === "pl" && e.spent_through === "credit_card");
    if (spend && e.date.startsWith(month)) byPerson.set(e.created_by, (byPerson.get(e.created_by) ?? 0) + e.amount);
  }

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={card.name} back="/app/cards">
        {card.mine && (
          <Link href={`/app/cards/${id}/edit`} className="icon-btn" aria-label="Edit card">
            <IconPencil size={18} />
          </Link>
        )}
      </ScreenHead>

      <div className="card mx-5 p-4">
        <div className="text-[13.5px] font-semibold t-secondary mb-1.5">{owed < 0 ? "In credit by" : "Owed"}</div>
        <div className={`text-[28px] font-semibold num ${owed > 0 ? "t-red" : owed < 0 ? "t-green" : ""}`}>
          {formatINR(Math.abs(owed))}
        </div>
        <div className="text-[13px] font-semibold t-tertiary mt-1.5">
          {[
            card.shared ? `Family card, ${card.mine ? "yours" : card.owner_name}` : "Personal card",
            card.due_day ? `due the ${ordinalDay(card.due_day)}` : null,
            card.status === "closed" ? "closed" : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
        {byPerson.size > 1 && (
          <div className="text-[13px] font-semibold t-secondary mt-2.5">
            This month:{" "}
            {[...byPerson].map(([uid, v]) => `${uid === me.id ? "You" : nameOf(uid)} ${formatINR(v)}`).join(" · ")}
          </div>
        )}
      </div>

      {card.status === "active" && (
        <div className="px-5 mt-3 flex gap-2.5">
          <div className="flex-1">
            <AddEntryButton prefill={{ cardId: id }}>Pay the bill</AddEntryButton>
          </div>
          {card.mine && (
            <div className="flex-1">
              <AdjustCardButton cardId={id} owed={owed} />
            </div>
          )}
        </div>
      )}

      <div className="section-label">On this card</div>
      <div className="px-5 flex flex-col gap-2">
        {entries.length === 0 && <p className="text-[14px] font-semibold t-tertiary">Nothing yet.</p>}
        {entries.map((e) =>
          e.hidden ? (
            <div key={e.id} className="txn-row" style={{ cursor: "default" }}>
              <div className="txn-icon">
                <IconEyeOff size={17} stroke={1.8} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="txn-title">Personal spend</div>
                <div className="txn-sub">
                  {formatDayMonth(e.date)} · {nameOf(e.created_by)}
                </div>
              </div>
              <span className="txn-amt">− {formatINR(e.amount)}</span>
            </div>
          ) : (
            <TransactionRow
              key={e.id}
              t={entryRow(e, names)}
              sign={
                e.type === "card_payment" || (e.kind === "pl" && e.spent_through === "manual") ? "in" : "out"
              }
            />
          ),
        )}
      </div>

      {card.mine && (
        <div className="px-5 mt-8">
          {card.status === "closed" ? (
            <RpcButton fn="fp_update_card" args={{ p_id: id, p_payload: { status: "active" } }}>
              Reopen card
            </RpcButton>
          ) : (
            <RemoveButton
              fn="fp_remove_card"
              args={{ p_id: id }}
              label={entries.length > 0 ? "Close card" : "Delete card"}
              title={entries.length > 0 ? "Close this card?" : "Delete this card?"}
              action={entries.length > 0 ? "Close" : "Delete"}
              then="/app/cards"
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
