import Link from "next/link";
import { redirect } from "next/navigation";
import { IconPencil } from "@tabler/icons-react";
import { createClient } from "@/lib/supabase/server";
import { ordinalDay } from "@/lib/bills";
import { budgetKind, budgetResult } from "@/lib/budget-result";
import { entryRow } from "@/lib/entry-row";
import { formatDate, formatINR, periodLabel, todayInIndia } from "@/lib/format";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { BudgetDetail, Transaction } from "@/lib/types";
import CloseBudgetButton from "@/components/close-budget-button";
import RemoveButton from "@/components/remove-button";
import RpcButton from "@/components/rpc-button";
import TransactionRow from "@/components/transaction-row";
import { Line, Meter, ScreenHead } from "@/components/ui";

const DAY = 86400000;

export default async function BudgetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [me, people, detailRes, catsRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase.rpc("fp_get_budget_detail", { p_budget_id: id }),
    supabase.from("categories").select("id, name, color"),
  ]);
  const detail = detailRes.data as BudgetDetail | null;
  if (!detail) redirect("/app/budgets");
  const { budget: b, allocations } = detail;

  // The spends behind the total, by the same rules the database counts with.
  let query = supabase.from("transactions").select("*").eq("kind", "pl").eq("type", "expense");
  if (b.specific) query = query.eq("budget_id", id);
  else {
    query = query.gte("date", b.start_date).lte("date", b.end_date);
    query =
      b.type === "monthly"
        ? query.eq("scope_type", "personal").eq("purse", "family").is("budget_id", null)
        : query.eq("scope_type", "project").eq("scope_id", b.project_id!);
  }
  const { data: rows } = await query.order("date", { ascending: false }).order("created_at", { ascending: false });
  const cats = catsRes.data ?? [];
  const entries = ((rows ?? []) as Transaction[]).filter(
    (t) => cats.find((c) => c.id === t.category_id)?.name !== "Balance Write-off",
  );

  const closed = !!b.closed_at;
  const spent = b.closed_spent ?? detail.total_spent;
  const added = closed ? detail.total_spent - spent : 0;
  const left = b.total_amount - spent;
  const result = budgetResult(spent, b.total_amount);
  const pct = b.total_amount > 0 ? Math.round((spent / b.total_amount) * 100) : 0;

  const byPerson = new Map<string, number>();
  const outside = new Map<string, number>();
  const allocated = new Set(allocations.map((a) => a.category_id));
  for (const t of entries) {
    byPerson.set(t.created_by, (byPerson.get(t.created_by) ?? 0) + t.amount);
    if (!allocated.has(t.category_id ?? "")) {
      const name = cats.find((c) => c.id === t.category_id)?.name ?? "Uncategorised";
      outside.set(name, (outside.get(name) ?? 0) + t.amount);
    }
  }

  const today = todayInIndia();
  const days = Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / DAY) + 1;
  const day = Math.round((Date.parse(today) - Date.parse(b.start_date)) / DAY) + 1;
  const running = !closed && !b.ended && day >= 1;
  // Only worth saying once a few days have gone by.
  const reach = running && day >= 5 && spent > 0 && left > 0 ? Math.ceil((day * b.total_amount) / spent) : null;
  const names = { meId: me.id, users: people, categories: cats };
  const canClose = b.can_edit && !closed && (b.ended || b.type !== "monthly");
  const canDelete = b.specific ? b.created_by === me.id : b.type === "monthly" ? me.role === "admin" : b.can_edit;

  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title={b.name} back="/app/budgets">
        {b.can_edit && !closed && (
          <Link href={`/app/budgets/${id}/edit`} className="icon-btn" aria-label="Edit budget">
            <IconPencil size={18} />
          </Link>
        )}
      </ScreenHead>

      <div className="card mx-5 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="text-[13.5px] font-semibold t-secondary mb-1.5">
            {left < 0 ? "Over by" : closed || b.ended ? "Not used" : "Left"}
          </div>
          {closed && <span className={`badge ${result.good ? "green" : "inactive"}`}>{result.label}</span>}
        </div>
        <div className={`text-[28px] font-semibold num mb-3 ${left < 0 ? "t-red" : ""}`}>
          {formatINR(Math.abs(left))}
        </div>
        <Meter value={spent} max={b.total_amount} over={left < 0} />
        <div className="flex justify-between gap-3 mt-2 text-[13px] font-semibold t-tertiary">
          <span className="num">
            {formatINR(spent)} of {formatINR(b.total_amount)}
          </span>
          <span>{pct}% used</span>
        </div>
        <p className="text-[13px] font-semibold t-tertiary mt-2.5 leading-relaxed">
          {[
            budgetKind(b),
            periodLabel(b.start_date, b.end_date),
            running ? `day ${day} of ${days}` : null,
            b.specific ? (b.shared ? `Family, by ${b.created_by === me.id ? "you" : b.owner_name}` : "only you see it") : null,
            !b.active && !closed ? "switched off" : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {reach !== null && b.type === "monthly" && reach <= days && (
          <p className="text-[13px] font-semibold t-red mt-1.5">
            At this pace it runs out on the {ordinalDay(reach)}.
          </p>
        )}
        {closed && (
          <p className="text-[13px] font-semibold t-secondary mt-1.5 leading-relaxed">
            Closed on {formatDate(b.closed_at!)}
            {b.closed_by_name ? ` by ${b.closed_by_name}` : ""}.
            {added !== 0 &&
              ` Since then, entries changed by ${formatINR(added)}. The result above is as it was closed.`}
          </p>
        )}
      </div>

      {canClose && b.ended && (
        <div className="px-5 mt-3">
          <CloseBudgetButton budgetId={id} spent={spent} total={b.total_amount} />
        </div>
      )}

      {allocations.length > 0 && (
        <>
          <div className="section-label">By category</div>
          <div className="card mx-5 px-4 py-2.5">
            {allocations.map((a) => (
              <div key={a.id} className="py-2">
                <div className="flex items-center justify-between gap-3 mb-1.5 text-[14px] font-semibold">
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="dot" style={{ background: a.category_color }} />
                    <span className="truncate">{a.category_name}</span>
                  </span>
                  <span className={`num shrink-0 ${a.spent > a.amount ? "t-red" : "t-secondary"}`}>
                    {formatINR(a.spent)} of {formatINR(a.amount)}
                  </span>
                </div>
                <Meter value={a.spent} max={a.amount} over={a.spent > a.amount} />
              </div>
            ))}
          </div>
        </>
      )}

      {outside.size > 0 && (
        <>
          <div className="section-label">{allocations.length > 0 ? "Other categories" : "By category"}</div>
          <div className="card mx-5 px-4 py-2.5">
            {[...outside]
              .sort((x, y) => y[1] - x[1])
              .map(([name, v]) => (
                <Line key={name} k={name} v={formatINR(v)} />
              ))}
          </div>
        </>
      )}

      {byPerson.size > 1 && (
        <>
          <div className="section-label">Who spent it</div>
          <div className="card mx-5 px-4 py-2.5">
            {[...byPerson].map(([uid, v]) => (
              <Line
                key={uid}
                k={uid === me.id ? "You" : (people.find((p) => p.id === uid)?.name ?? "Family member")}
                v={formatINR(v)}
              />
            ))}
          </div>
        </>
      )}

      <div className="section-label">Entries</div>
      <div className="px-5 flex flex-col gap-2">
        {entries.length === 0 && <p className="text-[14px] font-semibold t-tertiary">Nothing yet.</p>}
        {entries.slice(0, 50).map((t) => (
          <TransactionRow key={t.id} t={entryRow(t, names)} />
        ))}
        {entries.length > 50 && (
          <Link href={`/app/entries?month=${b.end_date.slice(0, 7)}`} className="btn btn-ghost w-full">
            See all entries
          </Link>
        )}
      </div>

      {(b.can_edit || canDelete) && (
        <div className="px-5 mt-8 flex flex-col gap-2.5">
          {b.can_edit && closed && (
            <RpcButton fn="fp_close_budget" args={{ p_budget_id: id, p_close: false }}>
              Reopen budget
            </RpcButton>
          )}
          {canClose && !b.ended && (
            <CloseBudgetButton budgetId={id} spent={spent} total={b.total_amount} early />
          )}
          {b.can_edit && !closed && (
            <RpcButton fn="fp_set_budget_active" args={{ p_budget_id: id, p_active: !b.active }}>
              {b.active ? "Switch off" : "Switch on"}
            </RpcButton>
          )}
          {canDelete && (
            <RemoveButton
              fn="fp_delete_budget"
              args={{ p_budget_id: id }}
              label="Delete budget"
              title="Delete this budget?"
              action="Delete"
              then="/app/budgets"
            >
              {b.specific
                ? b.shared
                  ? "Its spends stay as Family spends and count in the monthly budget of their month. To keep the result, close it instead."
                  : "Its spends stay as your Personal spends. To keep the result, close it instead."
                : "The spends stay. To keep the result, close it instead."}
            </RemoveButton>
          )}
        </div>
      )}
    </div>
  );
}
