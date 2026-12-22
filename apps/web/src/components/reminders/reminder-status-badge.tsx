import type { ReminderDisplayStatus } from '@pokkisham/shared-types';
import { Badge } from '@/components/ui/badge';
import { REMINDER_STATUS_LABELS, REMINDER_STATUS_VARIANTS } from '@/lib/reminder-labels';

export function ReminderStatusBadge({
  status,
  daysUntilDue,
}: {
  status: ReminderDisplayStatus;
  daysUntilDue?: number;
}) {
  const extra =
    status === 'overdue' && daysUntilDue !== undefined
      ? ` · ${Math.abs(daysUntilDue)}d`
      : status === 'upcoming' && daysUntilDue !== undefined
        ? ` · ${daysUntilDue}d`
        : '';
  return (
    <Badge variant={REMINDER_STATUS_VARIANTS[status]}>
      {REMINDER_STATUS_LABELS[status]}
      {extra}
    </Badge>
  );
}
