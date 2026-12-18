import { describe, expect, it } from 'vitest';
import {
  createFamilySchema,
  customRoleSchema,
  invitationSchema,
  invitationTokenSchema,
  newPasswordFormSchema,
  safeRedirectPath,
  signUpSchema,
} from './workspace';

const FAMILY = '7d1f3c1e-6d2a-4c55-9a43-2c1f6b8e4a10';
const ROLE = '0b6a3f7e-3c8d-4f5b-a2a1-9e5d7c4b3a21';

describe('auth schemas', () => {
  it('normalises email and enforces the password policy', () => {
    const ok = signUpSchema.safeParse({
      displayName: ' Asha ',
      email: ' Asha@Example.COM ',
      password: 'longenough1',
    });
    expect(ok.success && ok.data).toEqual({
      displayName: 'Asha',
      email: 'asha@example.com',
      password: 'longenough1',
    });

    for (const password of ['short1', 'onlyletterslong', '1234567890']) {
      expect(signUpSchema.safeParse({ displayName: 'A', email: 'a@b.co', password }).success).toBe(
        false,
      );
    }
  });

  it('requires matching password confirmation', () => {
    const result = newPasswordFormSchema.safeParse({
      password: 'longenough1',
      confirmPassword: 'longenough2',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['confirmPassword']);
  });
});

describe('workspace schemas', () => {
  it('turns blank optional fields into null', () => {
    const result = createFamilySchema.parse({
      familyName: 'Iyer Family',
      displayName: 'Arjun',
      relationship: '  ',
    });
    expect(result.relationship).toBeNull();
  });

  it('needs either an existing person or a name for an invitation', () => {
    const base = { familyId: FAMILY, email: 'x@example.com', roleId: ROLE };
    expect(invitationSchema.safeParse({ ...base, memberId: '', displayName: '' }).success).toBe(
      false,
    );
    expect(invitationSchema.safeParse({ ...base, displayName: 'Kavin' }).success).toBe(true);
    expect(invitationSchema.safeParse({ ...base, memberId: FAMILY }).data?.memberId).toBe(FAMILY);
  });

  it('accepts only known permissions for custom roles', () => {
    expect(
      customRoleSchema.safeParse({ familyId: FAMILY, name: 'X', permissions: ['view'] }).success,
    ).toBe(true);
    expect(
      customRoleSchema.safeParse({ familyId: FAMILY, name: 'X', permissions: ['root'] }).success,
    ).toBe(false);
  });

  it('accepts only well-formed invitation tokens', () => {
    expect(invitationTokenSchema.safeParse('a'.repeat(64)).success).toBe(true);
    expect(invitationTokenSchema.safeParse('A'.repeat(64)).success).toBe(false);
    expect(invitationTokenSchema.safeParse('../../etc').success).toBe(false);
  });
});

describe('safeRedirectPath', () => {
  it('allows same-site paths only', () => {
    expect(safeRedirectPath('/family?tab=1')).toBe('/family?tab=1');
    expect(safeRedirectPath('https://evil.example')).toBe('/');
    expect(safeRedirectPath('//evil.example')).toBe('/');
    expect(safeRedirectPath('/\\evil.example')).toBe('/');
    expect(safeRedirectPath('/ok\nSet-Cookie: x')).toBe('/');
    expect(safeRedirectPath(undefined, '/login')).toBe('/login');
  });
});
