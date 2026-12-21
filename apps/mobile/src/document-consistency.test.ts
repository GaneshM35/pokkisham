import { describe, expect, it } from 'vitest';
import {
  canEditDocumentUi as mobileCanEdit,
  isDocumentSteward as mobileSteward,
} from './document-access';
import {
  canEditDocumentUi as webCanEdit,
  isDocumentSteward as webSteward,
} from '../../web/src/lib/document-access';

const MANAGER = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';

describe('web and mobile document authorization helpers', () => {
  it('agree on stewardship, editor limits and admin isolation', () => {
    const stewardInput = {
      memberId: MANAGER,
      managedByMemberId: MANAGER,
      ownerMemberIds: [OWNER],
      ownerAccessPending: false,
    };
    expect(mobileSteward(stewardInput)).toBe(webSteward(stewardInput));

    const adminInput = {
      memberId: ADMIN,
      managedByMemberId: MANAGER,
      ownerMemberIds: [OWNER],
      ownerAccessPending: false,
    };
    expect(mobileSteward(adminInput)).toBe(false);
    expect(webSteward(adminInput)).toBe(false);

    const editor = {
      archived: false,
      hasEditPermission: true,
      steward: false,
      privacy: 'shared',
      hasEditGrant: true,
    };
    expect(mobileCanEdit(editor)).toBe(webCanEdit(editor));
    expect(
      mobileCanEdit({
        archived: false,
        hasEditPermission: true,
        steward: false,
        privacy: 'private',
        hasEditGrant: false,
      }),
    ).toBe(false);
  });
});
