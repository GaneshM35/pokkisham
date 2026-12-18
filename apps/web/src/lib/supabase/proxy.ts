import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import type { Database } from '@pokkisham/shared-types';
import type { PublicSupabaseConfig } from '@pokkisham/validation';

/**
 * Refreshes the Supabase session cookie on every request and reports whether
 * the request carries a valid session. Optimistic only: pages and Server
 * Actions re-check the user, and Postgres RLS is the real authority.
 */
export async function updateSession(request: NextRequest, config: PublicSupabaseConfig) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(config.url, config.publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Do not run code between creating the client and getClaims(): it refreshes
  // the session and must see the original cookies.
  const { data } = await supabase.auth.getClaims();
  return { response, signedIn: Boolean(data?.claims?.sub) };
}
