import type { CookieOptionsWithName } from '@supabase/ssr';

/**
 * Session cookies are only ever read on the server (proxy, Server Components,
 * Server Actions), so page scripts never need them: keep them httpOnly.
 */
export const SESSION_COOKIE_OPTIONS: CookieOptionsWithName = {
  path: '/',
  sameSite: 'lax',
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
};
