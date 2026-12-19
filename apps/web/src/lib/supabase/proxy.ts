import type { NextResponse, NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import type { Database } from '@pokkisham/shared-types';
import type { PublicSupabaseConfig } from '@pokkisham/validation';
import { SESSION_COOKIE_OPTIONS } from './cookies';

/**
 * Refreshes the Supabase session cookie on every request and reports whether
 * the request carries a valid session. Optimistic only: pages and Server
 * Actions re-check the user, and Postgres RLS is the real authority.
 *
 * `forward` builds the pass-through response from the (possibly updated)
 * request, so refreshed cookies reach Server Components.
 */
export async function updateSession(
  request: NextRequest,
  config: PublicSupabaseConfig,
  forward: () => NextResponse,
) {
  let response = forward();

  const supabase = createServerClient<Database>(config.url, config.publishableKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = forward();
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Do not run code between creating the client and getClaims(): it refreshes
  // the session and must see the original cookies.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  if (!signedIn) return { response, signedIn, assurance: 'signed_out' as const };

  const [assurance, factors] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  const verifiedTotp = (factors.data?.totp ?? []).some((factor) => factor.status === 'verified');
  const protectedSession =
    !assurance.error && !factors.error && verifiedTotp && assurance.data?.currentLevel === 'aal2';

  return {
    response,
    signedIn,
    assurance: protectedSession
      ? ('protected' as const)
      : verifiedTotp
        ? ('challenge' as const)
        : ('enroll' as const),
  };
}
