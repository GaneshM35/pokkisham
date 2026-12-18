import type { DecimalString, UUID } from './primitives';

export const FAMILY_ROLES = ['admin', 'member', 'viewer', 'custom'] as const;
export type FamilyRole = (typeof FAMILY_ROLES)[number];

export const FAMILY_ROLE_LABELS: Record<FamilyRole, string> = {
  admin: 'Family Admin',
  member: 'Member',
  viewer: 'Viewer',
  custom: 'Custom Role',
};

export const PERMISSIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'export',
  'manage_members',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * Who can see a record. Enforced in the database through RLS (Milestone 2+);
 * the UI only reflects what the database already allows.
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
 * A person in a family workspace. A member may or may not have a login
 * (`userId` is null for e.g. children or elderly parents managed by others).
 * Legal ownership of records always points at a member, never at an auth user.
 */
export interface FamilyMember {
  id: UUID;
  familyId: UUID;
  displayName: string;
  relationship: string;
  userId: UUID | null;
  role: FamilyRole | null;
}

/**
 * One legal owner's share of a record. Shares on a record must sum to 100.
 */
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
