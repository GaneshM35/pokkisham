import { describe, expect, it } from 'vitest';
import type { FxRateTable, InsurancePolicySummary, Reminder } from '@pokkisham/shared-types';
import { InvalidDateError, addDays, daysBetween, formatDate, todayIn } from './dates';
import { annualisedPremium, summarizeCoverage } from './insurance';
import { reminderDisplayStatus, reminderStatus, upcomingReminders } from './reminders';

describe('dates', () => {
  it('computes day differences across month and leap-year boundaries', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-12-18', '2026-12-01')).toBe(-17);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('rejects impossible dates', () => {
    expect(() => daysBetween('2026-02-30', '2026-03-01')).toThrow(InvalidDateError);
  });

  it('resolves "today" in India even when UTC is still on the previous day', () => {
    expect(todayIn('Asia/Kolkata', new Date('2026-12-17T20:00:00Z'))).toBe('2026-12-18');
  });

  it('keeps a date-only expiry on 31 December from shifting across UTC midnight', () => {
    expect(todayIn('Asia/Kolkata', new Date('2026-12-31T18:29:00Z'))).toBe('2026-12-31');
    expect(todayIn('Asia/Kolkata', new Date('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
    expect(daysBetween('2026-12-31', '2026-12-31')).toBe(0);
  });

  it('uses the IANA zone rather than a fixed offset when daylight saving applies', () => {
    expect(todayIn('America/New_York', new Date('2026-03-08T06:30:00Z'))).toBe('2026-03-08');
    expect(todayIn('America/New_York', new Date('2026-03-08T07:30:00Z'))).toBe('2026-03-08');
    expect(todayIn('America/New_York', new Date('2026-11-01T05:30:00Z'))).toBe('2026-11-01');
  });

  it('formats dates deterministically', () => {
    expect(formatDate('2027-01-05')).toBe('5 Jan 2027');
  });
});

describe('reminders', () => {
  const base: Reminder = {
    id: 'r',
    familyId: 'f',
    kind: 'premium_due',
    title: 'Premium',
    dueDate: '2026-12-20',
    amount: null,
    ownerMemberId: null,
    confirmedAt: null,
  };

  it('never auto-completes a reminder whose date has passed', () => {
    expect(reminderStatus(base, '2026-12-25')).toBe('overdue');
    expect(
      reminderStatus({ ...base, confirmedAt: '2026-12-19T10:00:00+05:30' }, '2026-12-25'),
    ).toBe('completed');
    expect(reminderStatus(base, '2026-12-20')).toBe('due_today');
  });

  it('lists open reminders within the window, soonest first', () => {
    const list = upcomingReminders(
      [
        { ...base, id: 'later', dueDate: '2027-01-10' },
        { ...base, id: 'overdue', dueDate: '2026-12-01' },
        { ...base, id: 'far', dueDate: '2027-06-01' },
        { ...base, id: 'done', dueDate: '2026-12-19', confirmedAt: '2026-12-18T09:00:00+05:30' },
      ],
      '2026-12-18',
      { windowDays: 60 },
    );
    expect(list.map((r) => r.id)).toEqual(['overdue', 'later']);
  });

  it('calculates upcoming, due soon, due today and overdue without storing those states', () => {
    const open = { lifecycle: 'open' as const, dueOn: '2026-12-31' };
    expect(reminderDisplayStatus(open, '2026-12-20')).toBe('upcoming');
    expect(reminderDisplayStatus(open, '2026-12-24')).toBe('due_soon');
    expect(reminderDisplayStatus(open, '2026-12-31')).toBe('due_today');
    expect(reminderDisplayStatus(open, '2027-01-01')).toBe('overdue');
    expect(reminderDisplayStatus({ ...open, lifecycle: 'completed' }, '2027-01-01')).toBe(
      'completed',
    );
    expect(reminderDisplayStatus({ ...open, lifecycle: 'dismissed' }, '2026-12-31')).toBe(
      'dismissed',
    );
    expect(reminderDisplayStatus({ ...open, lifecycle: 'cancelled' }, '2026-12-31')).toBe(
      'cancelled',
    );
  });
});

describe('insurance coverage', () => {
  const fx: FxRateTable = { base: 'INR', asOf: '2026-12-01', rates: {} };
  const policy = (overrides: Partial<InsurancePolicySummary>): InsurancePolicySummary => ({
    id: 'p',
    familyId: 'f',
    owners: [{ memberId: 'a', sharePercent: '100' }],
    managedByMemberId: 'a',
    privacy: 'family',
    policyType: 'term',
    insurer: 'Insurer',
    planName: 'Plan',
    policyholderMemberId: 'a',
    insuredMemberIds: ['a'],
    sumAssured: { amount: '10000000', currency: 'INR' },
    premium: { amount: '1500', currency: 'INR' },
    premiumFrequency: 'monthly',
    renewalDate: '2027-03-01',
    ...overrides,
  });

  it('annualises recurring premiums and ignores single-premium policies', () => {
    expect(annualisedPremium(policy({})).amount).toBe('18000');
    expect(annualisedPremium(policy({ premiumFrequency: 'single' })).amount).toBe('0');
  });

  it('summarises cover per policy type and finds the next renewal', () => {
    const summary = summarizeCoverage(
      [
        policy({ id: 'p1' }),
        policy({
          id: 'p2',
          sumAssured: { amount: '5000000', currency: 'INR' },
          renewalDate: '2027-01-15',
        }),
        policy({
          id: 'p3',
          policyType: 'health',
          premiumFrequency: 'yearly',
          premium: { amount: '24000', currency: 'INR' },
          renewalDate: '2026-11-01',
        }),
      ],
      { baseCurrency: 'INR', fx, today: '2026-12-18' },
    );
    expect(summary.byType.find((t) => t.policyType === 'term')?.sumAssured.amount).toBe('15000000');
    expect(summary.totalAnnualPremium.amount).toBe('60000');
    expect(summary.nextRenewal).toEqual({ policyId: 'p2', date: '2027-01-15', daysUntil: 28 });
  });
});
