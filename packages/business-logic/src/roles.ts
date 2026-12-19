import type { Permission, RoleKind } from '@pokkisham/shared-types';

export interface RoleSummary {
  id: string;
  kind: RoleKind;
  name: string;
  description: string | null;
  isCustom: boolean;
  permissions: Permission[];
}

const ROLE_ORDER: Record<RoleKind, number> = { admin: 0, member: 1, viewer: 2, custom: 3 };

/** System roles first (Admin, Member, Viewer), then custom roles in creation order. */
export function orderRoles<T extends Pick<RoleSummary, 'kind'>>(roles: T[]): T[] {
  return [...roles].sort((a, b) => ROLE_ORDER[a.kind] - ROLE_ORDER[b.kind]);
}

/**
 * Roles the current user may hand out: never more access than their own.
 * The database enforces the same rule; this only hides options that would fail.
 */
export function assignableRoles<T extends Pick<RoleSummary, 'permissions'>>(
  roles: T[],
  mine: ReadonlySet<Permission> | readonly Permission[],
): T[] {
  const held = new Set(mine);
  return roles.filter((r) => r.permissions.every((p) => held.has(p)));
}
