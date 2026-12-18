/**
 * Content-Security-Policy for every page. Scripts and style elements need the
 * per-request nonce (applied by Next.js automatically). Style *attributes* are
 * allowed inline because charts set widths and colours with them; attribute
 * styles cannot execute script. The browser never talks to Supabase directly,
 * so `connect-src` stays on our own origin.
 */
export function buildContentSecurityPolicy(nonce: string, isDev: boolean): string {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    `style-src-attr 'unsafe-inline'`,
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    `connect-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function createNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString('base64');
}
