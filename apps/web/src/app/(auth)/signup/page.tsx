import type { Metadata } from 'next';
import Link from 'next/link';
import { safeRedirectPath } from '@pokkisham/validation';
import { AuthShell } from '@/components/auth/auth-shell';
import { SignUpForm } from '@/components/auth/auth-forms';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignUpPage({ searchParams }: PageProps<'/signup'>) {
  const params = await searchParams;
  const next = safeRedirectPath(params.next, '/onboarding');
  const loginHref = next === '/onboarding' ? '/login' : `/login?next=${encodeURIComponent(next)}`;

  return (
    <AuthShell
      title="Create your account"
      description="One account works across every family workspace you join."
      footer={
        <>
          Already have an account?{' '}
          <Link href={loginHref} className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SignUpForm next={next} />
    </AuthShell>
  );
}
