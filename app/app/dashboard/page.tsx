import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { getMe } from "@/lib/session";
import type { HomeData } from "@/lib/types";
import BrandMark from "@/components/brand-mark";
import HomeView from "@/components/home-view";

/** The server runs in UTC; the greeting is for someone in India. */
function greeting(): string {
  const h = Number(
    new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }),
  );
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** "December" — the month the person is in, not the server’s. */
function thisMonth(): string {
  return new Date().toLocaleDateString("en-IN", { month: "long", timeZone: "Asia/Kolkata" });
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const supabase = await createClient();
  const [me, homeRes, { tab }] = await Promise.all([getMe(), supabase.rpc("fp_home"), searchParams]);
  if (homeRes.error) throw failed("dashboard", "Could not load your home screen.", homeRes);
  const data = homeRes.data as HomeData;

  const spends = await supabase
    .from("transactions")
    .select("id")
    .eq("created_by", me.id)
    .eq("type", "expense")
    .limit(1);
  const budgeter = me.role === "admin" || me.can_manage_budgets;
  const steps = [
    { label: "Set your bank and cash balance", done: data.money[0]?.amount != null, href: "/app/dashboard?check=1" },
    { label: "Record your first spend with the + button", done: (spends.data?.length ?? 0) > 0, href: "/app/entries" },
    // The budget step only matters until the family has had one.
    ...(budgeter
      ? [{
          label: "Set this month's family budget",
          done: data.budgets.some((b) => b.type === "monthly"),
          href: "/app/budgets/new",
        }]
      : []),
  ];

  return (
    <div className="min-h-screen leading-[1.2] px-5 pt-5">
      <div className="flex items-center justify-between gap-3 pb-4">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold t-secondary">
            {greeting()}, {me.name.split(" ")[0]}
          </div>
          <h1 className="text-[20px] font-extrabold">{thisMonth()}</h1>
        </div>
        <BrandMark />
      </div>
      <HomeView
        data={data}
        steps={steps}
        initialTab={tab === "me" || tab === "family" ? tab : me.home_tab}
      />
    </div>
  );
}
