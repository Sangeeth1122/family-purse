"use client";

import { useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Calls a database function and keeps track of "working" and "it failed".
 *  Returns undefined on failure, with the message left in `error`. */
export function useRpc() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = useCallback(async <T = unknown>(
    fn: string,
    args: Record<string, unknown> = {},
  ): Promise<{ data: T } | undefined> => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await createClient().rpc(fn, args);
    setBusy(false);
    if (err) {
      setError(err.message);
      return undefined;
    }
    return { data: data as T };
  }, []);

  return { busy, error, setError, call };
}
