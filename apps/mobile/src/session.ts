import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export interface MobileFamily {
  familyId: string;
  familyName: string;
  baseCurrency: string;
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
export function useMyFamilies(userId: string | undefined): {
  families: MobileFamily[] | null;
  reload: () => void;
} {
  const [loaded, setLoaded] = useState<{ userId: string; families: MobileFamily[] } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!supabase || !userId) return;
    let cancelled = false;
    supabase
      .from('family_memberships')
      .select('family_id, joined_at, family:families(name, base_currency), role:roles(name)')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('joined_at')
      .then(({ data }) => {
        if (cancelled) return;
        setLoaded({
          userId,
          families: (data ?? []).flatMap((row) =>
            row.family && row.role
              ? [
                  {
                    familyId: row.family_id,
                    familyName: row.family.name,
                    baseCurrency: row.family.base_currency,
                    roleName: row.role.name,
                  },
                ]
              : [],
          ),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [userId, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // Another account's families are never shown after switching users.
  const families = loaded && loaded.userId === userId ? loaded.families : null;
  return { families, reload };
}
