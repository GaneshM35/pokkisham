import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell } from '@/components/auth/auth-shell';
import { CreateFamilyForm } from '@/components/family/create-family-form';
import { getWorkspace, requireProtectedSession, requireUser } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Create a family workspace' };

export default async function OnboardingPage() {
  const user = await requireUser();
  await requireProtectedSession('/onboarding');
  const workspace = await getWorkspace();
  const hasFamilies = (workspace?.memberships.length ?? 0) > 0;

  return (
    <AuthShell
      title={hasFamilies ? 'Create another family workspace' : 'Create your family workspace'}
      description="You will be its Family Admin. Admins manage members and settings — they do not see other members’ private records."
      footer={
        hasFamilies ? (
          <Link href="/" className="font-medium text-primary hover:underline">
            Back to my workspace
          </Link>
        ) : (
          <>Waiting for an invitation instead? Open the link you were sent.</>
        )
      }
    >
      <CreateFamilyForm defaultDisplayName={user.displayName} />
    </AuthShell>
  );
}
