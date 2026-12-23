import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { getMe } from "@/lib/session";
import type { HomeData } from "@/lib/types";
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

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const supabase = await createClient();
  const [me, homeRes, { tab }] = await Promise.all([getMe(), supabase.rpc("fp_home"), searchParams]);
  if (homeRes.error) throw failed("dashboard", "Could not load your home screen.", homeRes);

  return (
    <div className="min-h-screen leading-[1.2] px-5 pt-5">
      <div className="pb-4">
        <div className="text-[15px] font-semibold t-secondary">
          {greeting()}, {me.name.split(" ")[0]}
        </div>
        <h1 className="text-[19px] font-bold">Family Purse</h1>
      </div>
      <HomeView
        data={homeRes.data as HomeData}
        initialTab={tab === "me" || tab === "family" ? tab : me.home_tab}
      />
    </div>
  );
}
