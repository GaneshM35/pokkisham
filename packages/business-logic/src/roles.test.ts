import { describe, expect, it } from 'vitest';
import { assignableRoles, orderRoles, type RoleSummary } from './roles';

const role = (id: string, kind: RoleSummary['kind'], permissions: RoleSummary['permissions']) => ({
  id,
  kind,
  permissions,
});

describe('orderRoles', () => {
  it('puts system roles first and keeps custom roles in their given order', () => {
    const roles = [
      role('c1', 'custom', []),
      role('v', 'viewer', []),
      role('a', 'admin', []),
      role('c2', 'custom', []),
      role('m', 'member', []),
    ];
    expect(orderRoles(roles).map((r) => r.id)).toEqual(['a', 'm', 'v', 'c1', 'c2']);
    expect(roles[0]?.id).toBe('c1');
  });
});

describe('assignableRoles', () => {
  const roles = [
    role('admin', 'admin', ['view', 'manage_members', 'manage_roles']),
    role('member', 'member', ['view', 'create']),
    role('viewer', 'viewer', ['view']),
    role('none', 'custom', []),
  ];

  it('only offers roles whose permissions the user already holds', () => {
    expect(assignableRoles(roles, ['view', 'create', 'manage_members']).map((r) => r.id)).toEqual([
      'member',
      'viewer',
      'none',
    ]);
  });

  it('accepts a set and offers everything to someone holding every permission', () => {
    const all = new Set(roles.flatMap((r) => r.permissions));
    expect(assignableRoles(roles, all)).toHaveLength(roles.length);
  });
});
