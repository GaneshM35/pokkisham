import { describe, expect, it } from 'vitest';
import {
  canCompleteReminderUi as mobileCanComplete,
  canEditReminderUi as mobileCanEdit,
  isReminderSteward as mobileSteward,
} from './reminder-access';
import {
  canCompleteReminderUi as webCanComplete,
  canEditReminderUi as webCanEdit,
  isReminderSteward as webSteward,
} from '../../web/src/lib/reminder-access';
import { monthGrid, shiftMonth } from './reminder-calendar';
import { monthGrid as webMonthGrid } from '../../web/src/lib/reminder-calendar';

const MANAGER = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const ASSIGNEE = '44444444-4444-4444-8444-444444444444';

describe('mobile reminder authorization helpers', () => {
  it('agrees with web on stewardship and Family Admin isolation', () => {
    const stewardInput = {
      memberId: MANAGER,
      managedByMemberId: MANAGER,
      ownerMemberIds: [OWNER],
      ownerAccessPending: false,
    };
    expect(mobileSteward(stewardInput)).toBe(webSteward(stewardInput));
    expect(
      mobileSteward({
        memberId: ADMIN,
        managedByMemberId: MANAGER,
        ownerMemberIds: [OWNER],
        ownerAccessPending: false,
      }),
    ).toBe(false);
  });

  it('does not give Family Admin a private override', () => {
    const adminEdit = {
      lifecycle: 'open',
      hasEditPermission: true,
      steward: false,
      privacy: 'private',
      hasEditGrant: false,
      generated: false,
      canEditSourceDocument: false,
    };
    expect(mobileCanEdit(adminEdit)).toBe(false);
    expect(webCanEdit(adminEdit)).toBe(false);
  });

  it('lets an assignee complete only when already assigned', () => {
    const assigned = {
      lifecycle: 'open',
      canEdit: false,
      assignedToMemberId: ASSIGNEE,
      memberId: ASSIGNEE,
    };
    expect(mobileCanComplete(assigned)).toBe(true);
    expect(webCanComplete(assigned)).toBe(true);
    expect(
      mobileCanComplete({
        ...assigned,
        memberId: OWNER,
      }),
    ).toBe(false);
  });
});

describe('mobile calendar month grid', () => {
  it('keeps due dates as calendar dates and matches web', () => {
    expect(monthGrid('2026-12')).toEqual(webMonthGrid('2026-12'));
    expect(monthGrid('2026-12').some((cell) => cell.date === '2026-12-31' && cell.inMonth)).toBe(
      true,
    );
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});
