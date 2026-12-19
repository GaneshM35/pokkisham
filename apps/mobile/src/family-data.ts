import { useCallback, useEffect, useState } from 'react';
import { orderRoles, type RoleSummary } from '@pokkisham/business-logic';
import { PERMISSIONS, type Permission } from '@pokkisham/shared-types';
import { supabase } from './supabase';

export type LoadState<T> =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/**
 * Loads data for `key` (e.g. a family). Results from a previous key are never
 * returned for the current one, so switching family or account cannot show
 * stale data. `load` must not change between renders (pass a module-level function).
 */
export function useLoader<T>(key: string | null, load: (key: string) => Promise<T>) {
  const [loaded, setLoaded] = useState<{ key: string; state: LoadState<T> } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    load(key)
      .then(
        (data): LoadState<T> => ({ status: 'ready', data }),
        (): LoadState<T> => ({ status: 'error' }),
      )
      .then((state) => {
        if (cancelled) return;
        setLoaded({ key, state });
        setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [key, load, version]);

  /** `silent` reloads without the pull-to-refresh spinner (e.g. after an action). */
  const refresh = useCallback((silent = false) => {
    if (!silent) setRefreshing(true);
    setVersion((v) => v + 1);
  }, []);

  const state: LoadState<T> = loaded && loaded.key === key ? loaded.state : { status: 'loading' };
  return { state, refreshing, refresh };
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

export interface FamilyPerson {
  id: string;
  name: string;
  relationship: string | null;
  linkedUserId: string | null;
  ownerAccessPending: boolean;
  membershipId: string | null;
  roleId: string | null;
}

export interface PendingInvitation {
  id: string;
  email: string;
  roleId: string;
  expiresAt: string;
  memberId: string | null;
  newMemberName: string | null;
}

export interface FamilyDetails {
  people: FamilyPerson[];
  roles: RoleSummary[];
  myPermissions: Permission[];
  /** Empty unless the caller can manage members. */
  invitations: PendingInvitation[];
}

/** Every query runs as the signed-in user, so RLS decides what comes back, as on the web. */
export async function loadFamilyDetails(familyId: string): Promise<FamilyDetails> {
  const db = client();
  const [people, memberships, roles, permissions] = await Promise.all([
    db
      .from('family_members')
      .select('id, display_name, relationship, linked_user_id, owner_access_pending')
      .eq('family_id', familyId)
      .order('created_at'),
    db
      .from('family_memberships')
      .select('id, member_id, role_id')
      .eq('family_id', familyId)
      .eq('status', 'active'),
    db
      .from('roles')
      .select(
        'id, kind, name, description, family_id, created_at, role_permissions(permission_key)',
      )
      .or(`family_id.is.null,family_id.eq.${familyId}`)
      .order('created_at'),
    db.rpc('get_my_permissions', { p_family_id: familyId }),
  ]);
  if (people.error || memberships.error || roles.error || permissions.error) {
    throw new Error('Could not load family');
  }

  const myPermissions = (permissions.data ?? []).filter((p): p is Permission =>
    (PERMISSIONS as readonly string[]).includes(p),
  );

  let invitations: PendingInvitation[] = [];
  if (myPermissions.includes('manage_members')) {
    const { data, error } = await db
      .from('family_invitations')
      .select('id, email, role_id, expires_at, member_id, new_member_display_name')
      .eq('family_id', familyId)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    if (error) throw new Error('Could not load invitations');
    invitations = (data ?? []).map((i) => ({
      id: i.id,
      email: i.email,
      roleId: i.role_id,
      expiresAt: i.expires_at,
      memberId: i.member_id,
      newMemberName: i.new_member_display_name,
    }));
  }

  const membershipOf = new Map((memberships.data ?? []).map((m) => [m.member_id, m]));
  return {
    myPermissions,
    invitations,
    roles: orderRoles(
      (roles.data ?? []).map((r) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        description: r.description,
        isCustom: r.family_id !== null,
        permissions: r.role_permissions.map((p) => p.permission_key as Permission),
      })),
    ),
    people: (people.data ?? []).map((p) => {
      const membership = membershipOf.get(p.id);
      return {
        id: p.id,
        name: p.display_name,
        relationship: p.relationship,
        linkedUserId: p.linked_user_id,
        ownerAccessPending: p.owner_access_pending,
        membershipId: membership?.id ?? null,
        roleId: membership?.role_id ?? null,
      };
    }),
  };
}

export async function loadProfileName(userId: string): Promise<string> {
  const { data, error } = await client()
    .from('user_profiles')
    .select('display_name')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error('Could not load profile');
  return data?.display_name ?? '';
}

export interface AuditEntry {
  id: number;
  action: string;
  actorUserId: string | null;
  createdAt: string;
}

/** Latest 50 entries. Only members with view_audit_log get rows back. */
export async function loadAuditLog(familyId: string): Promise<AuditEntry[]> {
  const { data, error } = await client()
    .from('audit_logs')
    .select('id, action, actor_user_id, created_at')
    .eq('family_id', familyId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error('Could not load audit log');
  return (data ?? []).map((e) => ({
    id: e.id,
    action: e.action,
    actorUserId: e.actor_user_id,
    createdAt: e.created_at,
  }));
}
