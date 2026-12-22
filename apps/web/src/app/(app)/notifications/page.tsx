import type { Metadata } from 'next';
import { GENERIC_REMINDER_NOTIFICATION } from '@pokkisham/shared-types';
import { openNotification } from '@/app/(app)/notifications/actions';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadMyNotifications } from '@/lib/notification-data';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Notifications' };

export default async function NotificationsPage() {
  const { active } = await requireWorkspace();
  const notices = await loadMyNotifications(active.familyId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Notices stay generic until you open the authorized reminder."
      />
      <Card>
        <CardHeader
          title="In-app reminders"
          description="Titles, amounts and document names are never shown here."
        />
        <CardBody>
          {notices.length === 0 ? (
            <p className="text-sm text-text-muted">No reminder notices right now.</p>
          ) : (
            <ul className="divide-y divide-border">
              {notices.map((notice) => (
                <li
                  key={notice.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-text">{GENERIC_REMINDER_NOTIFICATION}</p>
                    <p className="mt-1 text-xs text-text-muted">
                      {notice.readAt ? 'Read' : 'Unread'} · due {notice.occurrenceOn}
                    </p>
                  </div>
                  <form action={openNotification}>
                    <input type="hidden" name="notificationId" value={notice.id} />
                    <Button type="submit" size="sm" variant="secondary">
                      Open reminder
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
