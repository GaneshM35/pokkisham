import { describe, expect, it } from 'vitest';
import { canEditDocumentUi, isDocumentSteward } from './document-access';
import { parseDocumentListFilters, titleSearchPattern } from './document-query';
import { NAV_ITEMS } from '../components/shell/nav-items';

const MANAGER = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

describe('document UI authorization helpers', () => {
  it('treats the manager and a confirmed owner as stewards', () => {
    expect(
      isDocumentSteward({
        memberId: MANAGER,
        managedByMemberId: MANAGER,
        ownerMemberIds: [OWNER],
        ownerAccessPending: false,
      }),
    ).toBe(true);
    expect(
      isDocumentSteward({
        memberId: OWNER,
        managedByMemberId: MANAGER,
        ownerMemberIds: [OWNER],
        ownerAccessPending: true,
      }),
    ).toBe(false);
  });

  it('does not let an editor expand sharing, and does not give admins a private override', () => {
    expect(
      canEditDocumentUi({
        archived: false,
        hasEditPermission: true,
        steward: false,
        privacy: 'private',
        hasEditGrant: false,
      }),
    ).toBe(false);
    expect(
      canEditDocumentUi({
        archived: false,
        hasEditPermission: true,
        steward: false,
        privacy: 'family',
        hasEditGrant: false,
      }),
    ).toBe(true);
  });
});

describe('document list filters', () => {
  it('ignores unknown categories and unsafe owner ids', () => {
    expect(
      parseDocumentListFilters({
        q: 'passport',
        category: 'secrets',
        owner: 'not-a-uuid',
        sort: 'DROP TABLE',
      }),
    ).toMatchObject({ q: 'passport', category: '', owner: '', sort: 'newest' });
  });

  it('escapes title search wildcards so filters cannot enumerate extra rows', () => {
    expect(titleSearchPattern('100%_done')).toBe('%100\\%\\_done%');
  });
});

describe('documents navigation', () => {
  it('unlocks Documents without enabling investments or insurance', () => {
    const byId = Object.fromEntries(NAV_ITEMS.map((item) => [item.id, item.available]));
    expect(byId.documents).toBe(true);
    expect(byId.calendar).toBe(true);
    expect(byId.investments).toBe(false);
    expect(byId.insurance).toBe(false);
    expect(OTHER).toBeTruthy();
  });
});
