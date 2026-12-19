import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate } from '@pokkisham/business-logic';
import { invitationTokenSchema } from '@pokkisham/validation';
import { signOut } from '@/app/(auth)/actions';
import { AuthShell } from '@/components/auth/auth-shell';
import { AcceptInvitationForm } from '@/components/family/accept-invitation-form';
import { Button } from '@/components/ui/button';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireProtectedSession, requireUser } from '@/lib/workspace';

export const metadata: Metadata = {
  title: 'Family invitation',
  // The token is in the URL; never leak it to other sites.
  referrer: 'no-referrer',
};

const STATUS_MESSAGES = {
  accepted: 'This invitation has already been used.',
  revoked: 'This invitation was cancelled. Ask the family admin for a new one.',
  expired: 'This invitation has expired. Ask the family admin for a new one.',
} as const;

export default async function InvitationPage({ params }: PageProps<'/invite/[token]'>) {
  const user = await requireUser();
  const { token } = await params;
  await requireProtectedSession(`/invite/${token}`);
  const parsed = invitationTokenSchema.safeParse(token);

  let invitation = null;
  if (parsed.success) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.rpc('get_invitation', { p_token: parsed.data });
    invitation = data?.[0] ?? null;
  }

  if (!invitation) {
    return (
      <AuthShell title="Invitation not found">
        <p className="text-sm text-text-muted">
          Check that you opened the complete link. Invitation links work once.
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={`Join ${invitation.family_name}`}
      description={`${invitation.invited_by_name} invited you as ${invitation.role_name}.`}
      footer={
        <Link href="/" className="font-medium text-primary hover:underline">
          Not now
        </Link>
      }
    >
      {invitation.status !== 'pending' ? (
        <p className="text-sm text-text-muted">{STATUS_MESSAGES[invitation.status]}</p>
      ) : !invitation.email_matches ? (
        <div className="space-y-4 text-sm text-text-muted">
          <p>
            This invitation was sent to a different email address. You are signed in as{' '}
            <span className="font-medium text-text">{user.email}</span>.
          </p>
          <form action={signOut}>
            <Button type="submit" variant="secondary" className="w-full">
              Sign out and use the invited address
            </Button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <ul className="space-y-1.5 text-sm text-text-muted">
            <li>You keep a single Pokkisham login across every family you belong to.</li>
            <li>Your private records stay private — including from family admins.</li>
            <li>Expires {formatDate(invitation.expires_at.slice(0, 10))}.</li>
          </ul>
          <AcceptInvitationForm token={parsed.data!} />
        </div>
      )}
    </AuthShell>
  );
}
