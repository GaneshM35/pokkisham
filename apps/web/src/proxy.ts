import { NextResponse, type NextRequest } from 'next/server';
import { supabaseConfig } from '@/lib/env';
import { updateSession } from '@/lib/supabase/proxy';

/** Reachable without a session. Everything else requires sign-in. */
const PUBLIC_PATHS = ['/login', '/signup', '/forgot-password', '/check-email', '/auth/'];
/** Pointless when already signed in. */
const GUEST_ONLY_PATHS = ['/login', '/signup', '/forgot-password'];

function matches(pathname: string, paths: string[]) {
  return paths.some((p) => (p.endsWith('/') ? pathname.startsWith(p) : pathname === p));
}

function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}

export async function proxy(request: NextRequest) {
  // Without Supabase settings the pages render a setup notice instead.
  if (supabaseConfig.status !== 'configured') return NextResponse.next();

  const { response, signedIn } = await updateSession(request, supabaseConfig.config);
  const { pathname, search } = request.nextUrl;

  if (!signedIn && !matches(pathname, PUBLIC_PATHS)) {
    const url = new URL('/login', request.url);
    if (pathname !== '/') url.searchParams.set('next', `${pathname}${search}`);
    return redirectWithCookies(url, response);
  }
  if (signedIn && matches(pathname, GUEST_ONLY_PATHS)) {
    return redirectWithCookies(new URL('/', request.url), response);
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
