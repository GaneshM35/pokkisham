import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/auth-shell';
import { ResetPasswordForm } from '@/components/auth/auth-forms';
import { TotpChallengeForm } from '@/components/auth/mfa-forms';
import { readAssurance } from '@/lib/assurance';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Choose a new password' };

export default async function ResetPasswordPage() {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const assurance = await readAssurance(supabase);

  if (assurance === 'enroll') redirect('/mfa/enroll?next=/reset-password');
  if (assurance === 'challenge') {
    const { data } = await supabase.auth.mfa.listFactors();
    const factor = (data?.totp ?? []).find((item) => item.status === 'verified');
    if (!factor) redirect('/mfa/enroll?next=/reset-password');
    return (
      <AuthShell
        title="Confirm your authenticator"
        description="Enter a current code before choosing a new password."
      >
        <TotpChallengeForm factorId={factor.id} next="/reset-password" />
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" description={`For ${user.email}`}>
      <ResetPasswordForm />
    </AuthShell>
  );
}
