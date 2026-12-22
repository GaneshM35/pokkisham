import { Badge } from '../components';
import { REMINDER_STATUS_LABELS, REMINDER_STATUS_TONES } from '../reminder-labels';
import type { ReminderDisplayStatus } from '@pokkisham/shared-types';

export function ReminderStatusBadge({
  status,
  daysUntilDue,
}: {
  status: ReminderDisplayStatus;
  daysUntilDue: number;
}) {
  const label =
    status === 'overdue'
      ? `Overdue ${Math.abs(daysUntilDue)}d`
      : (REMINDER_STATUS_LABELS[status] ?? status);
  return <Badge label={label} tone={REMINDER_STATUS_TONES[status] ?? 'neutral'} />;
}
