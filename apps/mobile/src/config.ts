import { readSupabaseConfig } from '@pokkisham/validation';

/** EXPO_PUBLIC_* values must be referenced literally so Expo can inline them. */
export const supabaseConfig = readSupabaseConfig({
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  publishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});
