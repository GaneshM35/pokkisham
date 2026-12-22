import { describe, expect, it } from 'vitest';
import {
  createReminderSchema,
  familyReminderSettingsSchema,
  parseNoticeOffsets,
  updateReminderSchema,
} from './reminders';
import { parseReminderListFilters } from './reminder-query';

const FAMILY = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const REMINDER = '33333333-3333-4333-8333-333333333333';

describe('reminder form validation', () => {
  it('accepts a standalone reminder and keeps the due date date-only', () => {
    const parsed = createReminderSchema.parse({
      familyId: FAMILY,
      title: '  Tax filing  ',
      kind: 'tax_deadline',
      dueOn: '2026-12-31',
      description: '  File returns  ',
      dueTime: '09:30',
      timezone: 'Asia/Kolkata',
      privacy: 'private',
      ownerMemberIds: [OWNER],
      assignedToMemberId: '',
      noticeOffsets: parseNoticeOffsets(['30', '7', '0']),
    });
    expect(parsed.title).toBe('Tax filing');
    expect(parsed.dueOn).toBe('2026-12-31');
    expect(parsed.dueTime).toBe('09:30:00');
    expect(parsed.assignedToMemberId).toBeNull();
  });

  it('accepts numeric notice offsets from native clients', () => {
    expect(parseNoticeOffsets([30, 7, 0])).toEqual([30, 7, 0]);
  });

  it('rejects generated kinds, invalid dates and duplicate offsets', () => {
    expect(
      createReminderSchema.safeParse({
        familyId: FAMILY,
        title: 'Passport',
        kind: 'document_expiry',
        dueOn: '2026-02-30',
        ownerMemberIds: [OWNER],
        noticeOffsets: [7, 7],
      }).success,
    ).toBe(false);
  });

  it('accepts family reminder settings and rejects an invalid timezone', () => {
    const parsed = familyReminderSettingsSchema.parse({
      familyId: FAMILY,
      timezone: 'Asia/Kolkata',
      dueSoonDays: '7',
      noticeHour: '9',
      noticeOffsets: parseNoticeOffsets(['30', '7', '0']),
    });
    expect(parsed.dueSoonDays).toBe(7);
    expect(parsed.noticeHour).toBe(9);
    expect(
      familyReminderSettingsSchema.safeParse({
        familyId: FAMILY,
        timezone: 'Not/AZone',
        dueSoonDays: 7,
        noticeHour: 9,
        noticeOffsets: [7],
      }).success,
    ).toBe(false);
  });

  it('keeps generated reminder kinds on update', () => {
    const parsed = updateReminderSchema.parse({
      reminderId: REMINDER,
      title: 'Document expiry',
      kind: 'document_expiry',
      description: '',
      dueTime: '',
      timezone: '',
      assignedToMemberId: '',
      noticeOffsets: [7, 0],
    });
    expect(parsed.kind).toBe('document_expiry');
    expect(parsed.dueTime).toBeNull();
  });
});

describe('reminder list filters', () => {
  it('ignores unsafe filters and defaults to the attention view', () => {
    expect(
      parseReminderListFilters(
        {
          q: 'passport',
          kind: 'DROP TABLE',
          owner: 'not-a-uuid',
          view: 'secret',
          month: '2026-13',
        },
        '2026-12',
      ),
    ).toMatchObject({
      q: 'passport',
      kind: '',
      owner: '',
      view: 'attention',
      layout: 'list',
      month: '2026-12',
    });
  });
});
