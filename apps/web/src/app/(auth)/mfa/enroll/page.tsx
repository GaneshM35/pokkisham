import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { safeRedirectPath } from '@pokkisham/validation';
import { signOut } from '@/app/(auth)/actions';
import { AuthShell } from '@/components/auth/auth-shell';
import { TotpEnrollForm } from '@/components/auth/mfa-forms';
import { Button } from '@/components/ui/button';
import { mfaPath, readAssurance } from '@/lib/assurance';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Set up an authenticator' };

export default async function MfaEnrollPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  await requireUser();
  const next = safeRedirectPath((await searchParams).next);
  const supabase = await createSupabaseServerClient();
  const assurance = await readAssurance(supabase);
  if (assurance === 'protected') redirect(next);
  if (assurance === 'challenge') redirect(mfaPath('challenge', next));

  return (
    <AuthShell
      title="Set up an authenticator"
      description="Pokkisham requires an authenticator app before family records can be opened. A second authenticator is recommended in case one device is lost."
      footer={
        <form action={signOut}>
          <Button type="submit" variant="ghost">
            Sign out
          </Button>
        </form>
      }
    >
      <TotpEnrollForm next={next} />
    </AuthShell>
  );
}
