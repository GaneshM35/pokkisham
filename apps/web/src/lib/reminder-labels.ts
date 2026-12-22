import type {
  ReminderDisplayStatus,
  ReminderKind,
  ReminderLifecycle,
} from '@pokkisham/shared-types';
import { REMINDER_KIND_LABELS } from '@pokkisham/shared-types';
import type { BadgeVariant } from '@/components/ui/badge';

export const REMINDER_STATUS_LABELS: Record<ReminderDisplayStatus, string> = {
  upcoming: 'Upcoming',
  due_soon: 'Due soon',
  due_today: 'Due today',
  overdue: 'Overdue',
  completed: 'Completed',
  dismissed: 'Dismissed',
  cancelled: 'Cancelled',
};

export const REMINDER_STATUS_VARIANTS: Record<ReminderDisplayStatus, BadgeVariant> = {
  upcoming: 'neutral',
  due_soon: 'accent',
  due_today: 'warning',
  overdue: 'negative',
  completed: 'positive',
  dismissed: 'neutral',
  cancelled: 'neutral',
};

export const LIFECYCLE_LABELS: Record<ReminderLifecycle, string> = {
  open: 'Open',
  completed: 'Completed',
  dismissed: 'Dismissed',
  cancelled: 'Cancelled',
};

export function reminderKindLabel(kind: string): string {
  return REMINDER_KIND_LABELS[kind as ReminderKind] ?? 'Reminder';
}

export function formatDueTime(dueTime: string | null): string | null {
  if (!dueTime) return null;
  return dueTime.slice(0, 5);
}
