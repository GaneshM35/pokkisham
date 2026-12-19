import type { PokkishamClient } from '@pokkisham/api-client';

export type AssuranceState = 'signed_out' | 'enroll' | 'challenge' | 'protected';

export async function readAssurance(client: PokkishamClient): Promise<AssuranceState> {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) return 'signed_out';

  const [assurance, factors] = await Promise.all([
    client.auth.mfa.getAuthenticatorAssuranceLevel(),
    client.auth.mfa.listFactors(),
  ]);
  if (assurance.error || factors.error) return 'challenge';

  const verifiedTotp = (factors.data?.totp ?? []).some((factor) => factor.status === 'verified');
  if (!verifiedTotp) return 'enroll';
  if (assurance.data?.currentLevel !== 'aal2') return 'challenge';
  return 'protected';
}
