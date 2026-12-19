import { z } from 'zod';

const siteUrlSchema = z.url({ protocol: /^https?$/ });

/**
 * Base URL of the web app, used in invitation links and auth emails. It must
 * be listed under Supabase → Authentication → URL Configuration.
 */
export function normaliseSiteUrl(raw: string | undefined, fallback = 'http://localhost:3000') {
  const parsed = siteUrlSchema.safeParse(raw?.trim());
  return (parsed.success ? parsed.data : fallback).replace(/\/+$/, '');
}

export function invitationUrl(siteUrl: string, token: string): string {
  return `${siteUrl}/invite/${token}`;
}

/** Where auth emails land before continuing to `next` on the web app. */
export function authConfirmUrl(siteUrl: string, next: string): string {
  return `${siteUrl}/auth/confirm?next=${encodeURIComponent(next)}`;
}
