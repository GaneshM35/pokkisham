import { Database } from 'lucide-react';
import { supabaseConfig } from '@/lib/env';

const ENV_NAMES = {
  url: 'NEXT_PUBLIC_SUPABASE_URL',
  publishableKey: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
} as const;

/** Shown instead of sign-in when the web app has no Supabase settings. */
export function SetupNotice() {
  if (supabaseConfig.status === 'configured') return null;
  const keys =
    supabaseConfig.status === 'missing' ? supabaseConfig.missing : supabaseConfig.invalid;

  return (
    <div className="rounded-lg border border-warning/30 bg-warning-soft p-5 text-sm">
      <div className="flex items-center gap-2 font-semibold text-warning">
        <Database className="size-4" aria-hidden />
        Connect Supabase to sign in
      </div>
      <p className="mt-2 text-text">
        {supabaseConfig.status === 'missing' ? 'Missing settings:' : 'Check the format of:'}
      </p>
      <ul className="mt-1 space-y-1">
        {keys.map((k) => (
          <li key={k}>
            <code className="text-xs break-all">{ENV_NAMES[k]}</code>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-text-muted">
        Copy <code className="text-xs">apps/web/.env.example</code> to{' '}
        <code className="text-xs">apps/web/.env.local</code>, fill in the values from your Supabase
        project and restart the dev server. See the README for the database setup steps.
      </p>
    </div>
  );
}
