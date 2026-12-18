import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth/auth-shell';
import { ResetPasswordForm } from '@/components/auth/auth-forms';
import { requireUser } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Choose a new password' };

export default async function ResetPasswordPage() {
  const user = await requireUser();
  return (
    <AuthShell title="Choose a new password" description={`For ${user.email}`}>
      <ResetPasswordForm />
    </AuthShell>
  );
}
