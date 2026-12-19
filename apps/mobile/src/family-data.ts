import { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS, type Permission } from '@pokkisham/shared-types';
import { supabase } from './supabase';

export interface FamilyPerson {
  id: string;
  name: string;
  relationship: string | null;
  isMe: boolean;
  /** Role name of the active membership; null when the person has no access. */
  roleName: string | null;
  hasLogin: boolean;
  ownerAccessPending: boolean;
}

export interface FamilyDetails {
  people: FamilyPerson[];
  myPermissions: Permission[];
  /** Null when the caller cannot manage members (and so cannot see invitations). */
  pendingInvitations: number | null;
}

export type FamilyDetailsState =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; details: FamilyDetails };

/**
 * Read-only view of one family. Every query runs as the signed-in user, so RLS
 * decides what comes back exactly as it does on the web.
 */
export function useFamilyDetails(
  familyId: string | undefined,
  userId: string | undefined,
): { state: FamilyDetailsState; refreshing: boolean; refresh: () => void } {
  const [loaded, setLoaded] = useState<{ familyId: string; state: FamilyDetailsState } | null>(
    null,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const client = supabase;
    if (!client || !familyId || !userId) return;
    let cancelled = false;

    (async () => {
      const [people, memberships, roles, permissions] = await Promise.all([
        client
          .from('family_members')
          .select('id, display_name, relationship, linked_user_id, owner_access_pending')
          .eq('family_id', familyId)
          .order('created_at'),
        client
          .from('family_memberships')
          .select('member_id, role_id')
          .eq('family_id', familyId)
          .eq('status', 'active'),
        client.from('roles').select('id, name').or(`family_id.is.null,family_id.eq.${familyId}`),
        client.rpc('get_my_permissions', { p_family_id: familyId }),
      ]);
      if (people.error || memberships.error || roles.error || permissions.error) {
        throw new Error('Could not load family');
      }

      const myPermissions = (permissions.data ?? []).filter((p): p is Permission =>
        (PERMISSIONS as readonly string[]).includes(p),
      );
      let pendingInvitations: number | null = null;
      if (myPermissions.includes('manage_members')) {
        const invitations = await client
          .from('family_invitations')
          .select('id', { count: 'exact', head: true })
          .eq('family_id', familyId)
          .is('accepted_at', null)
          .is('revoked_at', null)
          .gt('expires_at', new Date().toISOString());
        pendingInvitations = invitations.count ?? 0;
      }

      const roleName = new Map((roles.data ?? []).map((r) => [r.id, r.name]));
      const roleOf = new Map(
        (memberships.data ?? []).map((m) => [m.member_id, roleName.get(m.role_id) ?? null]),
      );
      return {
        myPermissions,
        pendingInvitations,
        people: (people.data ?? []).map((p) => ({
          id: p.id,
          name: p.display_name,
          relationship: p.relationship,
          isMe: p.linked_user_id === userId,
          roleName: roleOf.get(p.id) ?? null,
          hasLogin: p.linked_user_id !== null,
          ownerAccessPending: p.owner_access_pending,
        })),
      };
    })()
      .then(
        (details): FamilyDetailsState => ({ status: 'ready', details }),
        (): FamilyDetailsState => ({ status: 'error' }),
      )
      .then((next) => {
        if (cancelled) return;
        setLoaded({ familyId, state: next });
        setRefreshing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [familyId, userId, version]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setVersion((v) => v + 1);
  }, []);

  // Data from a previously selected family is never shown for the current one.
  const state: FamilyDetailsState =
    loaded && loaded.familyId === familyId ? loaded.state : { status: 'loading' };
  return { state, refreshing, refresh };
}
