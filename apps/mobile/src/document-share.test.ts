import { describe, expect, it } from 'vitest';
import { activeShareRecipients, grantorDisplayName, uploadDateLabel } from './document-share';

const ME = '11111111-1111-4111-8111-111111111111';
const VIEWER = '22222222-2222-4222-8222-222222222222';
const REMOVED = '33333333-3333-4333-8333-333333333333';
const CHILD = '44444444-4444-4444-8444-444444444444';

const people = [
  { id: ME, displayName: 'Owner', linkedUserId: 'user-owner' },
  { id: VIEWER, displayName: 'Viewer', linkedUserId: 'user-viewer' },
  { id: REMOVED, displayName: 'Removed', linkedUserId: 'user-removed' },
  { id: CHILD, displayName: 'Child', linkedUserId: null },
];

describe('share helpers', () => {
  it('offers only active members of the current family, excluding the caller', () => {
    expect(activeShareRecipients(people, [ME, VIEWER], ME).map((person) => person.id)).toEqual([
      VIEWER,
    ]);
  });

  it('resolves the grantor from an active membership or a linked login', () => {
    expect(grantorDisplayName('user-owner', people, [{ memberId: ME, userId: 'user-owner' }])).toBe(
      'Owner',
    );
    expect(grantorDisplayName('user-removed', people, [])).toBe('Removed');
    expect(grantorDisplayName('missing', people, [])).toBe('A family member');
  });

  it('uses the completed upload date when present', () => {
    expect(uploadDateLabel('2026-12-21T10:00:00Z', '2026-12-20T10:00:00Z')).toBe('2026-12-21');
    expect(uploadDateLabel(null, '2026-12-20T10:00:00Z')).toBe('2026-12-20');
  });
});
