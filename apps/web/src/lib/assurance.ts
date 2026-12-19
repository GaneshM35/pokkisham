import type { SupabaseClient } from '@supabase/supabase-js';

export type AssuranceState = 'signed_out' | 'enroll' | 'challenge' | 'protected';

/**
 * Live MFA state for the current session. A token that still says aal2 is not
 * enough: the user must also have a verified TOTP factor right now.
 * Lookup failures fail closed and never count as a protected session.
 */
export async function readAssurance(supabase: SupabaseClient): Promise<AssuranceState> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return 'signed_out';

  const [assurance, factors] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (assurance.error || factors.error) return 'challenge';

  const verifiedTotp = (factors.data?.totp ?? []).some((factor) => factor.status === 'verified');
  if (!verifiedTotp) return 'enroll';
  if (assurance.data?.currentLevel !== 'aal2') return 'challenge';
  return 'protected';
}

export function mfaPath(state: AssuranceState, next = '/'): string {
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  if (state === 'enroll') return `/mfa/enroll?next=${encodeURIComponent(safeNext)}`;
  return `/mfa?next=${encodeURIComponent(safeNext)}`;
}
