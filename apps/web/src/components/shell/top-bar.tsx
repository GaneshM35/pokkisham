import Link from 'next/link';
import { ChevronDown, UserRound } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { Badge } from '@/components/ui/badge';

export function TopBar({ familyName, isDemo }: { familyName: string; isDemo: boolean }) {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="lg:hidden" aria-label="Pokkisham overview">
          <LogoMark />
        </Link>

        <button
          type="button"
          disabled
          title="Switching between family workspaces arrives with sign-in (Milestone 2)"
          className="flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-text disabled:cursor-not-allowed"
        >
          <span className="truncate">{familyName}</span>
          <ChevronDown className="size-4 text-text-subtle" aria-hidden />
        </button>
        {isDemo && <Badge variant="warning">Demo</Badge>}

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-xs text-text-subtle sm:inline">Not signed in</span>
          <span
            className="flex size-9 items-center justify-center rounded-full border border-border bg-surface text-text-muted"
            title="Sign-in arrives in Milestone 2"
          >
            <UserRound className="size-4" aria-hidden />
            <span className="sr-only">Not signed in</span>
          </span>
        </div>
      </div>
    </header>
  );
}
