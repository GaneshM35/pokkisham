import { describe, expect, it } from 'vitest';
import { canEditDocumentUi, isDocumentSteward } from './document-access';

const MANAGER = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';

describe('mobile document authorization helpers', () => {
  it('keeps pending owner confirmation from counting as stewardship', () => {
    expect(
      isDocumentSteward({
        memberId: OWNER,
        managedByMemberId: MANAGER,
        ownerMemberIds: [OWNER],
        ownerAccessPending: true,
      }),
    ).toBe(false);
  });

  it('does not treat an editor or Family Admin helper as a share steward', () => {
    expect(
      canEditDocumentUi({
        archived: false,
        hasEditPermission: true,
        steward: false,
        privacy: 'shared',
        hasEditGrant: true,
      }),
    ).toBe(true);
    expect(
      isDocumentSteward({
        memberId: 'admin',
        managedByMemberId: MANAGER,
        ownerMemberIds: [OWNER],
        ownerAccessPending: false,
      }),
    ).toBe(false);
  });
});
