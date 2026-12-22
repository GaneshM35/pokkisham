import Link from 'next/link';
import { Bell, Check, ChevronDown, LogOut, Plus, Settings } from 'lucide-react';
import { switchFamily } from '@/app/(app)/actions';
import { signOut } from '@/app/(auth)/actions';
import { LogoMark } from '@/components/brand/logo';
import { InitialAvatar } from '@/components/ui/avatar';
import type { CurrentUser, WorkspaceMembership } from '@/lib/workspace';
import { Popover } from './popover';

const MENU_ITEM =
  'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-text hover:bg-surface-muted';

export function TopBar({
  user,
  memberships,
  active,
  unreadNotifications = 0,
}: {
  user: CurrentUser;
  memberships: WorkspaceMembership[];
  active: WorkspaceMembership;
  unreadNotifications?: number;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="shrink-0 lg:hidden" aria-label="Pokkisham overview">
          <LogoMark />
        </Link>

        <Popover
          label="Switch family workspace"
          trigger={
            <>
              <span className="truncate font-semibold text-text">{active.familyName}</span>
              <ChevronDown className="size-4 shrink-0 text-text-subtle" aria-hidden />
            </>
          }
        >
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium tracking-wide text-text-subtle uppercase">
            Family workspaces
          </p>
          <ul>
            {memberships.map((m) => (
              <li key={m.familyId}>
                <form action={switchFamily}>
                  <input type="hidden" name="familyId" value={m.familyId} />
                  <button type="submit" className={MENU_ITEM}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{m.familyName}</span>
                      <span className="block text-xs text-text-muted">{m.role.name}</span>
                    </span>
                    {m.familyId === active.familyId && (
                      <Check className="size-4 shrink-0 text-primary" aria-label="Current" />
                    )}
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <div className="mt-1 border-t border-border pt-1">
            <Link href="/onboarding" className={MENU_ITEM}>
              <Plus className="size-4 text-text-muted" aria-hidden />
              Create another family
            </Link>
          </div>
        </Popover>

        <div className="ml-auto flex items-center gap-1">
          <Link
            href="/notifications"
            className="relative rounded-md p-2 text-text-muted hover:bg-surface-muted hover:text-text"
            aria-label={
              unreadNotifications > 0
                ? `Notifications, ${unreadNotifications} unread`
                : 'Notifications'
            }
          >
            <Bell className="size-5" aria-hidden />
            {unreadNotifications > 0 && (
              <span className="absolute top-1 right-1 size-2 rounded-full bg-primary" />
            )}
          </Link>
          <Popover
            label="Account menu"
            align="right"
            trigger={
              <>
                <span className="hidden max-w-40 truncate text-text-muted sm:inline">
                  {user.displayName}
                </span>
                <InitialAvatar name={user.displayName} />
              </>
            }
          >
            <div className="px-2.5 py-2">
              <p className="truncate text-sm font-medium">{user.displayName}</p>
              <p className="truncate text-xs text-text-muted">{user.email}</p>
            </div>
            <div className="border-t border-border pt-1">
              <Link href="/settings" className={MENU_ITEM}>
                <Settings className="size-4 text-text-muted" aria-hidden />
                Settings
              </Link>
              <form action={signOut}>
                <button type="submit" className={MENU_ITEM}>
                  <LogOut className="size-4 text-text-muted" aria-hidden />
                  Sign out
                </button>
              </form>
            </div>
          </Popover>
        </div>
      </div>
    </header>
  );
}
