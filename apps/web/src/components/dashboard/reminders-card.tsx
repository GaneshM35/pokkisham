import Link from 'next/link';
import { MONTH_SHORT_NAMES, formatDate } from '@pokkisham/business-logic';
import { ReminderStatusBadge } from '@/components/reminders/reminder-status-badge';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import type { ReminderListItem } from '@/lib/reminder-data';
import { reminderKindLabel } from '@/lib/reminder-labels';

export function RemindersCard({
  reminders,
  today,
}: {
  reminders: ReminderListItem[];
  today: string;
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader
        title="Upcoming reminders"
        description="Overdue and next 45 days. Visible records only."
        action={
          <Link href="/calendar" className="text-xs text-primary hover:underline">
            Open calendar
          </Link>
        }
      />
      <CardBody className="flex-1">
        {reminders.length === 0 ? (
          <p className="text-sm text-text-muted">Nothing due in the next 45 days.</p>
        ) : (
          <ul className="space-y-3.5">
            {reminders.map((reminder) => {
              const [, month = '1', day = '1'] = reminder.dueOn.split('-');
              return (
                <li key={reminder.id} className="flex items-start gap-3">
                  <div className="flex w-10 shrink-0 flex-col items-center rounded-md border border-border py-1 leading-none">
                    <span className="text-[10px] font-medium text-text-muted uppercase">
                      {MONTH_SHORT_NAMES[Number(month) - 1]}
                    </span>
                    <span className="mt-0.5 text-sm font-semibold tabular-nums">{Number(day)}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link
                        href={`/calendar/${reminder.id}`}
                        className="text-sm font-medium text-text hover:underline"
                      >
                        {reminder.displayTitle}
                      </Link>
                      <ReminderStatusBadge
                        status={reminder.displayStatus}
                        daysUntilDue={reminder.daysUntilDue}
                      />
                    </div>
                    <p className="mt-0.5 text-xs text-text-muted">
                      {reminderKindLabel(reminder.kind)} · {formatDate(reminder.dueOn)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
      <CardFooter>
        Reminders are only marked done when a family member confirms them. Today is{' '}
        {formatDate(today)}.
      </CardFooter>
    </Card>
  );
}
