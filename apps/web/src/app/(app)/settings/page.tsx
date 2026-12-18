import type { Metadata } from 'next';
import { Database, Palette, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { supabaseConfig } from '@/lib/env';

export const metadata: Metadata = { title: 'Settings' };

const ENV_NAMES = {
  url: 'NEXT_PUBLIC_SUPABASE_URL',
  publishableKey: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
} as const;

function SupabaseStatus() {
  switch (supabaseConfig.status) {
    case 'configured':
      return (
        <div className="space-y-1.5">
          <Badge variant="positive">Configured</Badge>
          <p className="text-sm text-text-muted">
            Public URL and publishable key are present and well-formed. The connection itself is not
            used or verified until sign-in arrives in Milestone 2.
          </p>
        </div>
      );
    case 'missing':
    case 'invalid': {
      const keys =
        supabaseConfig.status === 'missing' ? supabaseConfig.missing : supabaseConfig.invalid;
      return (
        <div className="space-y-1.5">
          <Badge variant="warning">
            {supabaseConfig.status === 'missing' ? 'Not configured' : 'Invalid'}
          </Badge>
          <p className="text-sm text-text-muted">
            {supabaseConfig.status === 'missing' ? 'Missing:' : 'Check the format of:'}
          </p>
          <ul className="space-y-1">
            {keys.map((k) => (
              <li key={k}>
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs break-all">
                  {ENV_NAMES[k]}
                </code>
              </li>
            ))}
          </ul>
          <p className="text-sm text-text-muted">
            Optional for now — the app runs on sample data. Copy{' '}
            <code className="text-xs">apps/web/.env.example</code> to{' '}
            <code className="text-xs">apps/web/.env.local</code> to configure.
          </p>
        </div>
      );
    }
  }
}

function Row({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-4 py-4 first:pt-0 last:pb-0">
      <Icon className="mt-0.5 size-5 shrink-0 text-text-muted" />
      <div className="min-w-0 flex-1">
        <h3 className="mb-1.5 text-sm font-medium">{title}</h3>
        {children}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />
      <Card className="max-w-3xl">
        <CardHeader title="Workspace & environment" />
        <CardBody className="divide-y divide-border">
          <Row icon={UserRound} title="Account">
            <p className="text-sm text-text-muted">
              Sign-up, sign-in, password reset and your profile arrive in Milestone 2.
            </p>
          </Row>
          <Row icon={Database} title="Supabase">
            <SupabaseStatus />
          </Row>
          <Row icon={Palette} title="Appearance">
            <p className="text-sm text-text-muted">
              Follows your device’s light or dark setting. A manual override is planned.
            </p>
          </Row>
        </CardBody>
      </Card>
    </div>
  );
}
