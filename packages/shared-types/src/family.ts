import type { DecimalString, UUID } from './primitives';

/** System roles plus per-family custom roles. */
export const FAMILY_ROLES = ['admin', 'member', 'viewer', 'custom'] as const;
export type FamilyRole = (typeof FAMILY_ROLES)[number];

export const FAMILY_ROLE_LABELS: Record<FamilyRole, string> = {
  admin: 'Family Admin',
  member: 'Member',
  viewer: 'Viewer',
  custom: 'Custom Role',
};

/**
 * Data permissions act on records a member can already see (privacy decides
 * visibility). Administration permissions manage the workspace and NEVER grant
 * access to anyone's records.
 */
export const DATA_PERMISSIONS = ['view', 'create', 'edit', 'delete', 'export'] as const;
export const ADMIN_PERMISSIONS = [
  'manage_members',
  'manage_roles',
  'manage_family',
  'view_audit_log',
] as const;
export const PERMISSIONS = [...DATA_PERMISSIONS, ...ADMIN_PERMISSIONS] as const;
export type DataPermission = (typeof DATA_PERMISSIONS)[number];
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, string> = {
  view: 'View',
  create: 'Create',
  edit: 'Edit',
  delete: 'Delete',
  export: 'Export',
  manage_members: 'Manage members',
  manage_roles: 'Manage roles',
  manage_family: 'Workspace settings',
  view_audit_log: 'Audit log',
};

/**
 * Who can see a record. Enforced in the database through RLS; the UI only
 * reflects what the database already allows. Admins get no override.
 */
export const PRIVACY_LEVELS = ['private', 'shared', 'family', 'admin_only'] as const;
export type PrivacyLevel = (typeof PRIVACY_LEVELS)[number];

export const PRIVACY_LEVEL_LABELS: Record<PrivacyLevel, string> = {
  private: 'Private',
  shared: 'Shared with selected members',
  family: 'Family-wide',
  admin_only: 'Admin-only',
};

/**
 * A person in ONE family workspace. Legal ownership always points here, never
 * at a login. `linkedUserId` is null for people who do not log in (children,
 * elderly parents); once set it is permanent.
 */
export interface FamilyMember {
  id: UUID;
  familyId: UUID;
  displayName: string;
  relationship: string;
  linkedUserId: UUID | null;
  /** Role of the person's active membership, or null when they have no access. */
  role: FamilyRole | null;
}

/** One legal owner's share of a record. Shares on a record must sum to 100. */
export interface Ownership {
  memberId: UUID;
  sharePercent: DecimalString;
}

/** Fields every family-owned record carries. */
export interface FamilyOwnedRecord {
  id: UUID;
  familyId: UUID;
  /** Legal owners. Distinct from whoever created or manages the record. */
  owners: Ownership[];
  /** Member who enters and maintains this record. */
  managedByMemberId: UUID;
  privacy: PrivacyLevel;
}
