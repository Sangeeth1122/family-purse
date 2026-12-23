import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** Everyone in the family, by the order they joined. */
export const getPeople = cache(async (): Promise<{ id: string; name: string }[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from("users").select("id, name").order("created_at");
  return data ?? [];
});
