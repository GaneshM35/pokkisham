import { normaliseSiteUrl, readAppEnvironment, readSupabaseConfig } from '@pokkisham/validation';

export const appEnvironment = readAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV);

/** EXPO_PUBLIC_* values must be referenced literally so Expo can inline them. */
export const supabaseConfig = readSupabaseConfig({
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  publishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

/** The web app, where invitation links and password reset emails open. */
export const siteUrl = normaliseSiteUrl(process.env.EXPO_PUBLIC_SITE_URL);
