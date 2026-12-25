import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { entryDirection, entryRow, onlyOneSide, spendPot } from "@/lib/entry-row";
import { monthSpan, shiftMonth, todayInIndia } from "@/lib/format";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { Loan, Transaction } from "@/lib/types";
import EntriesView from "@/components/entries-view";

/** One month of entries at a time, so it stays quick however many there are. */
export default async function EntriesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const asked = (await searchParams).month ?? "";
  const now = todayInIndia().slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : now;
  const { from, to, label } = monthSpan(month);

  const supabase = await createClient();
  const [me, people, rowsRes, catsRes, loansRes, projectsRes, sourcesRes, investRes] = await Promise.all([
    getMe(),
    getPeople(),
    supabase
      .from("transactions")
      .select("*")
      .gte("date", from)
      .lte("date", to)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("categories").select("id, name, color"),
    supabase.from("loans").select("id, direction, counterparty_name"),
    supabase.from("projects").select("id, name"),
    supabase.from("income_sources").select("id, name"),
    supabase.from("investments").select("id, name"),
  ]);
  if (rowsRes.error) throw failed("entries", "Could not load your entries.", rowsRes);

  const loans = (loansRes.data ?? []) as Pick<Loan, "id" | "direction" | "counterparty_name">[];
  const names = {
    meId: me.id,
    users: people,
    categories: catsRes.data ?? [],
    loans,
    projects: projectsRes.data ?? [],
    sources: sourcesRes.data ?? [],
    investments: investRes.data ?? [],
  };
  const rows = onlyOneSide((rowsRes.data ?? []) as Transaction[], me.id).map((t) => ({
    ...entryRow(t, names, { date: false }),
    by: t.scope_type === "personal" ? t.scope_id : t.created_by,
    // A written-off balance is neither earned nor spent.
    pl: t.kind === "pl" && names.categories.find((c) => c.id === t.category_id)?.name !== "Balance Write-off",
    dir: entryDirection(t, loans),
    pot: spendPot(t),
  }));

  return (
    <EntriesView
      key={month}
      rows={rows}
      label={label}
      prev={shiftMonth(month, -1)}
      next={month < now ? shiftMonth(month, 1) : null}
      meId={me.id}
      people={people}
    />
  );
}
