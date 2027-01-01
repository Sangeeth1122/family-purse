import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { ScreenHead } from "@/components/ui";
import BrandMark from "@/components/brand-mark";
import ReportView from "@/components/reports/report-view";
import { SMALL_SPEND } from "@/lib/report-cards";
import { getMe } from "@/lib/session";
import { parseOffset, parseView, reportPeriod } from "@/lib/report-period";
import type { ReportData } from "@/lib/types";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string; o?: string }>;
}) {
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

  return (
    <div className="min-h-screen pb-6">
      <ScreenHead title="Report" back="/app/dashboard">
        <BrandMark />
      </ScreenHead>
      {data ? (
        <ReportView
          data={data}
          view={view}
          offset={offset}
          label={period.label}
          canMark={me.role === "admin" || me.can_manage_budgets}
          meId={me.id}
          printHref={`/app/reports/print?v=${view}&o=${offset}`}
        />
      ) : (
        <div className="px-5 text-[14px] font-semibold t-tertiary">
          Join or create a family and your report starts building itself.
        </div>
      )}
    </div>
  );
}
