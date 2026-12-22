import Link from 'next/link';
import { formatDate } from '@pokkisham/business-logic';
import { PrivacyBadge } from '@/components/documents/privacy-badge';
import { ReminderStatusBadge } from '@/components/reminders/reminder-status-badge';
import { formatDueTime, reminderKindLabel } from '@/lib/reminder-labels';
import type { ReminderListItem } from '@/lib/reminder-data';

export function ReminderList({
  reminders,
  empty,
}: {
  reminders: ReminderListItem[];
  empty: string;
}) {
  if (reminders.length === 0) {
    return <p className="py-6 text-sm text-text-muted">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {reminders.map((reminder) => (
        <li key={reminder.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
          <div className="min-w-0">
            <Link
              href={`/calendar/${reminder.id}`}
              className="font-medium text-primary hover:underline"
            >
              {reminder.displayTitle}
            </Link>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
              <span>{reminderKindLabel(reminder.kind)}</span>
              <PrivacyBadge privacy={reminder.privacy} />
              {reminder.generated && <span>From document</span>}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 text-sm">
            <ReminderStatusBadge
              status={reminder.displayStatus}
              daysUntilDue={reminder.daysUntilDue}
            />
            <span className="text-text-muted">
              {formatDate(reminder.dueOn)}
              {formatDueTime(reminder.dueTime) ? ` · ${formatDueTime(reminder.dueTime)}` : ''}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
