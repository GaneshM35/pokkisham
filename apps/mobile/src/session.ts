import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export interface MobileFamily {
  familyId: string;
  familyName: string;
  roleName: string;
}

/** `undefined` while the stored session is being restored. */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  return session;
}

/** Families the signed-in user can access. RLS returns only their memberships. */
export function useMyFamilies(userId: string | undefined): MobileFamily[] | null {
  const [families, setFamilies] = useState<MobileFamily[] | null>(null);

  useEffect(() => {
    if (!supabase || !userId) return;
    let cancelled = false;
    supabase
      .from('family_memberships')
      .select('family_id, joined_at, family:families(name), role:roles(name)')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('joined_at')
      .then(({ data }) => {
        if (cancelled) return;
        setFamilies(
          (data ?? []).flatMap((row) =>
            row.family && row.role
              ? [{ familyId: row.family_id, familyName: row.family.name, roleName: row.role.name }]
              : [],
          ),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return families;
}
