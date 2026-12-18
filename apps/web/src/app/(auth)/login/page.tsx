import type { Metadata } from 'next';
import Link from 'next/link';
import { safeRedirectPath } from '@pokkisham/validation';
import { AuthShell } from '@/components/auth/auth-shell';
import { SignInForm } from '@/components/auth/auth-forms';

export const metadata: Metadata = { title: 'Sign in' };

const LINK_ERRORS: Record<string, string> = {
  link: 'That link is invalid or has expired. Request a new one.',
};

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const params = await searchParams;
  const next = safeRedirectPath(params.next);
  const error = typeof params.error === 'string' ? LINK_ERRORS[params.error] : undefined;
  const signupHref = next === '/' ? '/signup' : `/signup?next=${encodeURIComponent(next)}`;

  return (
    <AuthShell
      title="Sign in"
      description="Welcome back to your family’s treasury."
      footer={
        <>
          New to Pokkisham?{' '}
          <Link href={signupHref} className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {error && (
        <p role="alert" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-negative">
          {error}
        </p>
      )}
      <SignInForm next={next} />
    </AuthShell>
  );
}
