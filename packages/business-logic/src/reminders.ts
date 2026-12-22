import type {
  ISODate,
  Reminder,
  ReminderDisplayStatus,
  ReminderLifecycle,
  ReminderStatus,
} from '@pokkisham/shared-types';
import { daysBetween } from './dates';

export const DEFAULT_DUE_SOON_DAYS = 7;

/**
 * A reminder is completed only when a member has confirmed it. Passing the
 * due date makes it overdue, never done.
 */
export function reminderStatus(reminder: Reminder, today: ISODate): ReminderStatus {
  if (reminder.confirmedAt) return 'completed';
  const days = daysBetween(today, reminder.dueDate);
  if (days < 0) return 'overdue';
  if (days === 0) return 'due_today';
  return 'upcoming';
}

export interface ReminderView extends Reminder {
  status: ReminderStatus;
  /** Days until due; negative when overdue. */
  daysUntilDue: number;
}

export interface UpcomingRemindersOptions {
  /** How far ahead to look. Defaults to 60 days. */
  windowDays?: number;
  limit?: number;
}

/** Open reminders that are overdue or due within the window, soonest first. */
export function upcomingReminders(
  reminders: readonly Reminder[],
  today: ISODate,
  { windowDays = 60, limit }: UpcomingRemindersOptions = {},
): ReminderView[] {
  const views = reminders
    .map((r) => ({
      ...r,
      status: reminderStatus(r, today),
      daysUntilDue: daysBetween(today, r.dueDate),
    }))
    .filter((r) => r.status !== 'completed' && r.daysUntilDue <= windowDays)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  return limit === undefined ? views : views.slice(0, limit);
}

/**
 * Display status for persisted reminders. Lifecycle is stored; due-soon,
 * due-today, upcoming and overdue are calculated from the calendar due date
 * in the reminder timezone. A passed date never auto-completes.
 */
export function reminderDisplayStatus(
  reminder: { lifecycle: ReminderLifecycle; dueOn: ISODate },
  today: ISODate,
  dueSoonDays = DEFAULT_DUE_SOON_DAYS,
): ReminderDisplayStatus {
  if (reminder.lifecycle !== 'open') return reminder.lifecycle;
  const days = daysBetween(today, reminder.dueOn);
  if (days < 0) return 'overdue';
  if (days === 0) return 'due_today';
  if (days <= dueSoonDays) return 'due_soon';
  return 'upcoming';
}
