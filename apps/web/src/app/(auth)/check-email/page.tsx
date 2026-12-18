import type { Metadata } from 'next';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';

export const metadata: Metadata = { title: 'Check your email' };

export default function CheckEmailPage() {
  return (
    <AuthShell
      title="Check your email"
      footer={
        <Link href="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      }
    >
      <div className="flex gap-3 text-sm text-text-muted">
        <MailCheck className="size-5 shrink-0 text-primary" aria-hidden />
        <p>
          If the address can be used, we have sent a confirmation link to it. Open the link in this
          browser to finish creating your account. It can take a few minutes to arrive.
        </p>
      </div>
    </AuthShell>
  );
}
