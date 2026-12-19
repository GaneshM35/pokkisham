import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { safeRedirectPath } from '@pokkisham/validation';
import { signOut } from '@/app/(auth)/actions';
import { AuthShell } from '@/components/auth/auth-shell';
import { TotpChallengeForm } from '@/components/auth/mfa-forms';
import { Button } from '@/components/ui/button';
import { mfaPath, readAssurance } from '@/lib/assurance';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Confirm your authenticator' };

export default async function MfaChallengePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  await requireUser();
  const next = safeRedirectPath((await searchParams).next);
  const supabase = await createSupabaseServerClient();
  const assurance = await readAssurance(supabase);
  if (assurance === 'protected') redirect(next);
  if (assurance === 'enroll' || assurance === 'signed_out') redirect(mfaPath(assurance, next));

  const { data } = await supabase.auth.mfa.listFactors();
  const factor = (data?.totp ?? []).find((item) => item.status === 'verified');
  if (!factor) redirect(mfaPath('enroll', next));

  return (
    <AuthShell
      title="Confirm your authenticator"
      description="Family records stay locked until you enter a current code."
      footer={
        <form action={signOut}>
          <Button type="submit" variant="ghost">
            Sign out
          </Button>
        </form>
      }
    >
      <TotpChallengeForm factorId={factor.id} next={next} />
    </AuthShell>
  );
}
