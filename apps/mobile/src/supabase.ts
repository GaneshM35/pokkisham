import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import { createPokkishamClient, type PokkishamClient } from '@pokkisham/api-client';
import { supabaseConfig } from './config';
import { secureSessionStorage } from './secure-storage';

/** Null until EXPO_PUBLIC_SUPABASE_* are set in apps/mobile/.env. */
export const supabase: PokkishamClient | null =
  supabaseConfig.status === 'configured'
    ? createPokkishamClient(supabaseConfig.config, {
        auth: {
          storage: secureSessionStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

// Refresh tokens only while the app is in the foreground.
if (supabase) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
