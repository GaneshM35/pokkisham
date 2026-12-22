import { describe, expect, it } from 'vitest';
import { canCompleteReminderUi, canEditReminderUi, isReminderSteward } from './reminder-access';
import { monthGrid, shiftMonth } from './reminder-calendar';
import { NAV_ITEMS } from '../components/shell/nav-items';

const MANAGER = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const ASSIGNEE = '33333333-3333-4333-8333-333333333333';

describe('reminder UI authorization helpers', () => {
  it('treats the manager and a confirmed owner as stewards', () => {
    expect(
      isReminderSteward({
        memberId: MANAGER,
        managedByMemberId: MANAGER,
        ownerMemberIds: [OWNER],
        ownerAccessPending: false,
      }),
    ).toBe(true);
    expect(
      isReminderSteward({
        memberId: OWNER,
        managedByMemberId: MANAGER,
        ownerMemberIds: [OWNER],
        ownerAccessPending: true,
      }),
    ).toBe(false);
  });

  it('does not give Family Admin a private override', () => {
    expect(
      canEditReminderUi({
        lifecycle: 'open',
        hasEditPermission: true,
        steward: false,
        privacy: 'private',
        hasEditGrant: false,
        generated: false,
        canEditSourceDocument: false,
      }),
    ).toBe(false);
  });

  it('lets an assignee complete only when already assigned', () => {
    expect(
      canCompleteReminderUi({
        lifecycle: 'open',
        canEdit: false,
        assignedToMemberId: ASSIGNEE,
        memberId: ASSIGNEE,
      }),
    ).toBe(true);
    expect(
      canCompleteReminderUi({
        lifecycle: 'open',
        canEdit: false,
        assignedToMemberId: ASSIGNEE,
        memberId: OWNER,
      }),
    ).toBe(false);
  });
});

describe('calendar month grid', () => {
  it('keeps due dates as calendar dates', () => {
    const cells = monthGrid('2026-12');
    expect(cells.some((cell) => cell.date === '2026-12-31' && cell.inMonth)).toBe(true);
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('calendar navigation', () => {
  it('unlocks Calendar without enabling investments or insurance', () => {
    const byId = Object.fromEntries(NAV_ITEMS.map((item) => [item.id, item.available]));
    expect(byId.calendar).toBe(true);
    expect(byId.documents).toBe(true);
    expect(byId.investments).toBe(false);
    expect(byId.insurance).toBe(false);
    expect(byId.reports).toBe(false);
  });
});
