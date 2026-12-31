import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { ScreenHead } from "@/components/ui";
import ReportView from "@/components/reports/report-view";
import { CARD_NAMES, SMALL_SPEND } from "@/lib/report-cards";
import { getMe } from "@/lib/session";
import { parseOffset, parseView, reportPeriod } from "@/lib/report-period";
import type { ReportData } from "@/lib/types";

/**
 * One report on a page of its own.
 *
 * The report screen itself shows every card closed; opening one comes here
 * rather than expanding it in place, so nothing moves under your thumb and the
 * chart gets the whole screen. The same `fp_report` call serves both, so this
 * is one round trip like any other screen.
 */
export default async function ReportCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ card: string }>;
  searchParams: Promise<{ v?: string; o?: string }>;
}) {
  const { card } = await params;
  if (!CARD_NAMES[card]) notFound();

  const { v, o } = await searchParams;
  const view = parseView(v);
  const offset = parseOffset(o);
  const period = reportPeriod(view, offset);

  const supabase = await createClient();
  const [me, res] = await Promise.all([
    getMe(),
    supabase.rpc("fp_report", { p_from: period.from, p_to: period.to, p_small: SMALL_SPEND }),
  ]);
  if (res.error) throw failed("reports", "Could not build your report.", res);

  const data = res.data as ReportData | null;
  if (!data) notFound();

  return (
    <div className="min-h-screen pb-6">
      <ScreenHead title={CARD_NAMES[card]} back={`/app/reports?v=${view}&o=${offset}`} />
      <ReportView
        data={data}
        card={card}
        view={view}
        offset={offset}
        label={period.label}
        canMark={me.role === "admin" || me.can_manage_budgets}
        meId={me.id}
        printHref={`/app/reports/print?v=${view}&o=${offset}`}
      />
    </div>
  );
}
