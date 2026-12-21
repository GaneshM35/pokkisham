import type { AssuranceState } from './assurance';
import { readAssurance } from './assurance';
import { clearVaultSecrets } from './document-secrets';
import { supabase } from './supabase';
import { supabaseConfig } from './config';

export interface VaultSession {
  assurance: AssuranceState;
  accessToken: string | null;
  supabaseUrl: string;
  publishableKey: string;
}

export async function readVaultSession(): Promise<VaultSession | null> {
  if (!supabase || supabaseConfig.status !== 'configured') {
    clearVaultSecrets();
    return null;
  }
  const assurance = await readAssurance(supabase);
  const { data } = await supabase.auth.getSession();
  if (assurance !== 'protected' || !data.session?.access_token) {
    clearVaultSecrets();
    return {
      assurance,
      accessToken: data.session?.access_token ?? null,
      supabaseUrl: supabaseConfig.config.url,
      publishableKey: supabaseConfig.config.publishableKey,
    };
  }
  return {
    assurance,
    accessToken: data.session.access_token,
    supabaseUrl: supabaseConfig.config.url,
    publishableKey: supabaseConfig.config.publishableKey,
  };
}

export function vaultAuthMessage(assurance: AssuranceState | undefined): string | null {
  if (!assurance || assurance === 'signed_out') return 'You need to sign in first.';
  if (assurance !== 'protected') return 'Confirm your authenticator to continue';
  return null;
}
