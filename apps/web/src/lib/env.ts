import {
  normaliseSiteUrl,
  readAppEnvironment,
  readSupabaseConfig,
  type PublicSupabaseConfig,
} from '@pokkisham/validation';

export const appEnvironment = readAppEnvironment(process.env.NEXT_PUBLIC_APP_ENV);

/**
 * Public Supabase settings. NEXT_PUBLIC_* values must be referenced literally
 * so Next.js can inline them into client bundles.
 */
export const supabaseConfig = readSupabaseConfig({
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

export class SupabaseNotConfiguredError extends Error {
  constructor() {
    super(
      'Supabase is not configured. Copy apps/web/.env.example to apps/web/.env.local and set the public URL and publishable key.',
    );
    this.name = 'SupabaseNotConfiguredError';
  }
}

export function requireSupabaseConfig(): PublicSupabaseConfig {
  if (supabaseConfig.status !== 'configured') throw new SupabaseNotConfiguredError();
  return supabaseConfig.config;
}

/**
 * Base URL used in auth emails (confirmation, password reset). Must be listed
 * under Supabase → Authentication → URL Configuration → Redirect URLs.
 */
export function siteUrl(): string {
  return normaliseSiteUrl(process.env.SITE_URL);
}
