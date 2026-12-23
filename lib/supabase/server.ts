import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * The Supabase client for one server request.
 *
 * Wrapped in React's `cache()`, so the layout, the page and anything else
 * rendered for the same request share one client instead of building a new one
 * each time.
 */
export const createClient = cache(async () => {
  const cookieStore = await cookies();

  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component; cookie setting happens client-side.
          }
        },
      },
    },
  );

  // `auth.getUser()` is a network call to the Supabase auth server, not a local
  // token read. Every screen asks for it twice — once in app/app/layout.tsx and
  // again in the page — which was two full round trips to Supabase before a
  // single row of data was fetched. One request now makes one call and everyone
  // shares the answer. A call that passes its own JWT is left alone.
  const getUser = client.auth.getUser.bind(client.auth);
  let pending: ReturnType<typeof getUser> | null = null;
  client.auth.getUser = ((jwt?: string) => {
    if (jwt !== undefined) return getUser(jwt);
    if (!pending) pending = getUser();
    return pending;
  }) as typeof client.auth.getUser;

  return client;
});
