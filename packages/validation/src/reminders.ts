import { z } from 'zod';
import { isValidISODate } from '@pokkisham/business-logic';
import { REMINDER_KINDS } from '@pokkisham/shared-types';
import { privacyLevelSchema, uuidSchema } from './primitives';

export const STANDALONE_REMINDER_KINDS = [
  'premium_due',
  'policy_renewal',
  'fd_maturity',
  'investment_maturity',
  'tax_deadline',
  'other',
] as const;

export const DEFAULT_NOTICE_OFFSETS = [30, 15, 7, 3, 1, 0] as const;

const optionalDescription = z
  .string()
  .max(2000, 'Description can be up to 2000 characters')
  .transform((value) => {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  .nullable()
  .optional()
  .transform((value) => value ?? null);

const optionalDueTime = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null)
  .refine((value) => value === null || /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value), {
    message: 'Use a time as HH:MM',
  })
  .transform((value) => (value && value.length === 5 ? `${value}:00` : value));

const optionalTimezone = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null)
  .refine((value) => value === null || isValidTimeZone(value), {
    message: 'Choose a valid timezone',
  });

const optionalMemberId = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null)
  .refine((value) => value === null || uuidSchema.safeParse(value).success, {
    message: 'Choose a family member',
  });

const dueOnSchema = z
  .string()
  .refine(isValidISODate, { message: 'Use a valid YYYY-MM-DD date' })
  .refine((value) => value >= '1900-01-01' && value <= '2200-12-31', {
    message: 'Use a due date between 1900 and 2200',
  });

export function isValidTimeZone(value: string): boolean {
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function parseNoticeOffsets(value: unknown): number[] {
  const raw = Array.isArray(value) ? value : value == null ? [] : [value];
  return raw
    .map((item) => {
      if (typeof item === 'number') return item;
      if (typeof item === 'string') return item.trim();
      return '';
    })
    .filter((item) => item !== '')
    .map((item) => Number(item));
}

export const noticeOffsetsSchema = z
  .array(z.number().int().min(0, 'Notice offsets must be between 0 and 365 days').max(365))
  .min(1, 'Choose between 1 and 12 notice offsets')
  .max(12, 'Choose between 1 and 12 notice offsets')
  .superRefine((offsets, ctx) => {
    if (new Set(offsets).size !== offsets.length) {
      ctx.addIssue({ code: 'custom', message: 'Notice offsets must be unique' });
    }
  });

export const createReminderSchema = z.object({
  familyId: uuidSchema,
  title: z.string().trim().min(1, 'Give the reminder a title').max(120),
  kind: z.enum(STANDALONE_REMINDER_KINDS),
  dueOn: dueOnSchema,
  description: optionalDescription,
  dueTime: optionalDueTime,
  timezone: optionalTimezone,
  privacy: privacyLevelSchema.default('private'),
  ownerMemberIds: z.array(uuidSchema).min(1, 'Choose at least one owner').max(20),
  assignedToMemberId: optionalMemberId,
  noticeOffsets: noticeOffsetsSchema.default([...DEFAULT_NOTICE_OFFSETS]),
});

export const updateReminderSchema = z.object({
  reminderId: uuidSchema,
  title: z.string().trim().min(1, 'Give the reminder a title').max(120),
  kind: z.enum(REMINDER_KINDS),
  description: optionalDescription,
  dueTime: optionalDueTime,
  timezone: optionalTimezone,
  assignedToMemberId: optionalMemberId,
  noticeOffsets: noticeOffsetsSchema,
  dueOn: dueOnSchema.optional(),
});

export const reminderIdSchema = z.object({ reminderId: uuidSchema });

export const reminderPrivacySchema = z.object({
  reminderId: uuidSchema,
  privacy: privacyLevelSchema,
});

export const reminderOwnersSchema = z.object({
  reminderId: uuidSchema,
  ownerMemberIds: z.array(uuidSchema).min(1, 'Choose at least one owner').max(20),
});

export const reminderManagerSchema = z.object({
  reminderId: uuidSchema,
  memberId: uuidSchema,
});

export const reminderGrantSchema = z.object({
  reminderId: uuidSchema,
  granteeMemberId: uuidSchema,
  accessLevel: z.enum(['view', 'edit']).default('view'),
});

export const rescheduleReminderSchema = z.object({
  reminderId: uuidSchema,
  dueOn: dueOnSchema,
});

export const notificationIdSchema = z.object({ notificationId: uuidSchema });

export const familyReminderSettingsSchema = z.object({
  familyId: uuidSchema,
  timezone: z.string().trim().refine(isValidTimeZone, { message: 'Choose a valid timezone' }),
  dueSoonDays: z.coerce.number().int().min(1).max(90),
  noticeHour: z.coerce.number().int().min(0).max(23),
  noticeOffsets: noticeOffsetsSchema,
});
