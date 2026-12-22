import type { ISODate, ISODateTime, Money, UUID } from './primitives';

export const REMINDER_KINDS = [
  'premium_due',
  'policy_renewal',
  'fd_maturity',
  'investment_maturity',
  'document_expiry',
  'document_renewal',
  'tax_deadline',
  'other',
] as const;

export type ReminderKind = (typeof REMINDER_KINDS)[number];

export const REMINDER_KIND_LABELS: Record<ReminderKind, string> = {
  premium_due: 'Premium due',
  policy_renewal: 'Policy renewal',
  fd_maturity: 'FD maturity',
  investment_maturity: 'Investment maturity',
  document_expiry: 'Document expiry',
  document_renewal: 'Document renewal',
  tax_deadline: 'Tax deadline',
  other: 'Reminder',
};

export const REMINDER_LIFECYCLES = ['open', 'completed', 'dismissed', 'cancelled'] as const;
export type ReminderLifecycle = (typeof REMINDER_LIFECYCLES)[number];
export type ReminderDisplayStatus =
  'upcoming' | 'due_soon' | 'due_today' | 'overdue' | 'completed' | 'dismissed' | 'cancelled';

/**
 * A financial obligation or event. A reminder is only completed when a member
 * confirms it (`confirmedAt`) — it is never auto-completed by passing its date.
 */
export interface Reminder {
  id: UUID;
  familyId: UUID;
  kind: ReminderKind;
  title: string;
  dueDate: ISODate;
  amount: Money | null;
  ownerMemberId: UUID | null;
  confirmedAt: ISODateTime | null;
}

export type ReminderStatus = 'upcoming' | 'due_today' | 'overdue' | 'completed';

export interface ActivityItem {
  id: UUID;
  familyId: UUID;
  occurredAt: ISODateTime;
  actorMemberId: UUID;
  summary: string;
}
