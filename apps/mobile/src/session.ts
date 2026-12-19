import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { readAssurance, type AssuranceState } from './assurance';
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

/** Re-checks MFA after restore, refresh and returning to the app. */
export function useAssurance(
  session: Session | null | undefined,
  refreshKey = 0,
): AssuranceState | undefined {
  const [assurance, setAssurance] = useState<AssuranceState | undefined>(
    supabase ? undefined : 'signed_out',
  );

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let cancelled = false;
    const refresh = () => {
      if (!session) {
        setAssurance(session === undefined ? undefined : 'signed_out');
        return;
      }
      readAssurance(client).then((next) => {
        if (!cancelled) setAssurance(next);
      });
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [session, refreshKey]);

  return assurance;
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
