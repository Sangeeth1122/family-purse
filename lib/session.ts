import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { UserRow } from "@/lib/types";

/**
 * The signed-in person's own row. The layout and the page both need it, and
 * they render in the same request, so it is fetched once and shared.
 */
export const getMe = cache(async (): Promise<UserRow> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data } = await supabase.from("users").select("*").eq("id", user.id).maybeSingle();
  if (!data || !data.family_id) redirect("/setup");
  return data as UserRow;
});
