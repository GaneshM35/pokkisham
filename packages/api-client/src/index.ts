import {
  createClient,
  type SupabaseClient,
  type SupabaseClientOptions,
} from '@supabase/supabase-js';
import type { Database } from '@pokkisham/shared-types';
import type { PublicSupabaseConfig } from '@pokkisham/validation';

export type PokkishamClient = SupabaseClient<Database>;

/**
 * Platform-neutral Supabase client for non-Next.js runtimes (mobile, scripts).
 * The web app uses `@supabase/ssr` so sessions live in HTTP-only cookies.
 *
 * Only ever pass the publishable key here. The secret key bypasses RLS and
 * must stay in trusted server code.
 */
export function createPokkishamClient(
  config: PublicSupabaseConfig,
  options?: SupabaseClientOptions<'public'>,
): PokkishamClient {
  return createClient<Database>(config.url, config.publishableKey, options);
}

export { readSupabaseConfig, type PublicSupabaseConfig } from '@pokkisham/validation';
export * from './equity';
