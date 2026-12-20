import { NextResponse, type NextRequest } from 'next/server';
import { mfaPath } from '@/lib/assurance';
import { buildContentSecurityPolicy, createNonce } from '@/lib/csp';
import { supabaseConfig } from '@/lib/env';
import { updateSession } from '@/lib/supabase/proxy';

/** Reachable without a session. Everything else requires sign-in. */
const PUBLIC_PATHS = ['/login', '/signup', '/forgot-password', '/check-email', '/auth/'];
/** Pointless when already signed in. */
const GUEST_ONLY_PATHS = ['/login', '/signup', '/forgot-password'];
/** Signed-in, but allowed before TOTP. Family data is not. */
const AAL1_PATHS = ['/reset-password', '/mfa', '/mfa/'];

function matches(pathname: string, paths: string[]) {
  return paths.some((p) => (p.endsWith('/') ? pathname.startsWith(p) : pathname === p));
}

function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}

export async function proxy(request: NextRequest) {
  const nonce = createNonce();
  const csp = buildContentSecurityPolicy(nonce, process.env.NODE_ENV === 'development');

  // Next.js reads the nonce from the request's CSP header while rendering.
  const forward = () => {
    const headers = new Headers(request.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', csp);
    return NextResponse.next({ request: { headers } });
  };
  const withCsp = (response: NextResponse) => {
    response.headers.set('Content-Security-Policy', csp);
    return response;
  };

  // Without Supabase settings the pages render a setup notice instead.
  if (supabaseConfig.status !== 'configured') return withCsp(forward());

  const { response, signedIn, assurance } = await updateSession(
    request,
    supabaseConfig.config,
    forward,
  );
  const { pathname, search } = request.nextUrl;
  const api = pathname.startsWith('/api/');

  if (!signedIn && !matches(pathname, PUBLIC_PATHS)) {
    if (api) {
      return withCsp(
        NextResponse.json(
          { error: 'Sign in first' },
          { status: 401, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
        ),
      );
    }
    const url = new URL('/login', request.url);
    if (pathname !== '/') url.searchParams.set('next', `${pathname}${search}`);
    return withCsp(redirectWithCookies(url, response));
  }
  if (
    signedIn &&
    assurance !== 'protected' &&
    !matches(pathname, [...PUBLIC_PATHS, ...AAL1_PATHS])
  ) {
    if (api) {
      return withCsp(
        NextResponse.json(
          { error: 'Confirm your authenticator to continue' },
          { status: 403, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
        ),
      );
    }
    const next = `${pathname}${search}`;
    return withCsp(redirectWithCookies(new URL(mfaPath(assurance, next), request.url), response));
  }
  if (signedIn && matches(pathname, GUEST_ONLY_PATHS)) {
    const dest = assurance === 'protected' ? '/' : mfaPath(assurance);
    return withCsp(redirectWithCookies(new URL(dest, request.url), response));
  }
  return withCsp(response);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
