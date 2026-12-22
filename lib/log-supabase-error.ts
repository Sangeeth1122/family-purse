import type { PostgrestError } from "@supabase/supabase-js";

/**
 * Writes the real Postgres error to the server log and returns a short message
 * for the screen. The screen must not show the database's own words — they can
 * carry table and column names — but without this the log said only
 * "Could not load budgets." and the cause had to be guessed.
 */
export function failed(where: string, userMessage: string, ...results: { error: unknown }[]): Error {
  for (const r of results) {
    const e = r.error as PostgrestError | null;
    if (!e) continue;
    console.error(
      `[${where}] supabase error: ${JSON.stringify({
        code: e.code,
        message: e.message,
        details: e.details,
        hint: e.hint,
      })}`,
    );
  }
  return new Error(userMessage);
}

/**
 * Logs one query's error without failing the screen. For data a page can live
 * without (reminders, recurring bills, budget allocations): the screen still
 * renders, but the cause is readable in the server log instead of vanishing.
 */
export function logSupabaseError(where: string, error: unknown): void {
  const e = error as PostgrestError | null;
  if (!e) return;
  console.error(
    `[${where}] supabase error: ${JSON.stringify({
      code: e.code,
      message: e.message,
      details: e.details,
      hint: e.hint,
    })}`,
  );
}
