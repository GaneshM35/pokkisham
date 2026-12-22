import { MobileNav } from '@/components/shell/mobile-nav';
import { Sidebar } from '@/components/shell/sidebar';
import { TopBar } from '@/components/shell/top-bar';
import { SetupNotice } from '@/components/setup-notice';
import { supabaseConfig } from '@/lib/env';
import { countUnreadNotifications } from '@/lib/notification-data';
import { requireWorkspace } from '@/lib/workspace';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (supabaseConfig.status !== 'configured') {
    return (
      <div className="mx-auto flex min-h-dvh max-w-lg items-center px-4">
        <SetupNotice />
      </div>
    );
  }

  const { user, memberships, active } = await requireWorkspace();
  const unreadNotifications = await countUnreadNotifications(active.familyId);

  return (
    <div className="min-h-dvh">
      <Sidebar />
      <div className="lg:pl-64">
        <TopBar
          user={user}
          memberships={memberships}
          active={active}
          unreadNotifications={unreadNotifications}
        />
        <main className="mx-auto max-w-7xl px-4 pt-6 pb-28 sm:px-6 lg:px-8 lg:pb-12">
          {children}
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
