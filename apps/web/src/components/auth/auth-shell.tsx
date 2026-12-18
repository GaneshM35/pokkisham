import Link from 'next/link';
import { brand } from '@pokkisham/ui-tokens';
import { Logo } from '@/components/brand/logo';
import { supabaseConfig } from '@/lib/env';
import { SetupNotice } from '@/components/setup-notice';

export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Link href="/" aria-label="Pokkisham" className="mb-8 flex justify-center">
          <Logo />
        </Link>
        {supabaseConfig.status !== 'configured' ? (
          <SetupNotice />
        ) : (
          <div className="rounded-lg border border-border bg-surface p-6 shadow-xs sm:p-7">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            {description && <p className="mt-1.5 text-sm text-text-muted">{description}</p>}
            <div className="mt-6">{children}</div>
          </div>
        )}
        {footer && <div className="mt-5 text-center text-sm text-text-muted">{footer}</div>}
        <p className="mt-10 text-center text-xs text-text-subtle">{brand.tagline}</p>
      </div>
    </div>
  );
}
