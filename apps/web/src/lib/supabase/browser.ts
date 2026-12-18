import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@pokkisham/shared-types';
import { requireSupabaseConfig } from '@/lib/env';

/** Supabase client for Client Components. Uses the publishable key only. */
export function createSupabaseBrowserClient() {
  const { url, publishableKey } = requireSupabaseConfig();
  return createBrowserClient<Database>(url, publishableKey);
}
