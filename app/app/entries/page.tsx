import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { entryDirection, entryRow, onlyOneSide, spendPot } from "@/lib/entry-row";
import { monthSpan, shiftMonth, todayInIndia } from "@/lib/format";
import { getPeople } from "@/lib/people";
import { getMe } from "@/lib/session";
import type { Loan, Transaction } from "@/lib/types";
import EntriesView from "@/components/entries-view";

/** One month of entries at a time, so it stays quick however many there are. */
export default async function EntriesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; all?: string; q?: string }>;
}) {
  const params = await searchParams;
  const everything = params.all === "1";
  const asked = params.month ?? "";
  const now = todayInIndia().slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : now;
  const { from, to, label } = monthSpan(month);

  const supabase = await createClient();
  // The API hands out 1,000 rows at a time.
  async function load() {
    const data: Transaction[] = [];
    for (let start = 0; ; start += 1000) {
      let q = supabase.from("transactions").select("*");
      if (!everything) q = q.gte("date", from).lte("date", to);
      const res = await q
        .order("date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(start, start + 999);
      if (res.error) return { data, error: res.error };
      data.push(...((res.data ?? []) as Transaction[]));
      if ((res.data ?? []).length < 1000) return { data, error: null };
    }
  }

  const [me, people, rowsRes, catsRes, loansRes, projectsRes, sourcesRes, investRes] = await Promise.all([
    getMe(),
    getPeople(),
    load(),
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
    tag: t.scope_type === "project" ? "Project" : t.budget_id ? "Budget" : "Interest",
  }));

  return (
    <EntriesView
      key={everything ? "all" : month}
      everything={everything}
      initialQuery={everything ? (params.q ?? "") : ""}
      rows={rows}
      label={everything ? "All months" : label}
      prev={shiftMonth(month, -1)}
      next={!everything && month < now ? shiftMonth(month, 1) : null}
      meId={me.id}
      people={people}
    />
  );
}
