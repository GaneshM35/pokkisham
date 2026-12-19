import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { PERMISSIONS, type Permission, type RoleKind } from '@pokkisham/shared-types';
import { mfaPath, readAssurance } from '@/lib/assurance';
import { supabaseConfig } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Which family the user is looking at. Only a preference — RLS decides access. */
export const ACTIVE_FAMILY_COOKIE = 'pk_family';

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
}

export interface WorkspaceMembership {
  membershipId: string;
  familyId: string;
  familyName: string;
  baseCurrency: string;
  memberId: string;
  memberName: string;
  role: { id: string; kind: RoleKind; name: string };
}

export interface Workspace {
  user: CurrentUser;
  memberships: WorkspaceMembership[];
  active: WorkspaceMembership | null;
  permissions: ReadonlySet<Permission>;
}

/**
 * The signed-in user, verified with the Supabase Auth server (not just read
 * from the cookie). Deduplicated per render.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (supabaseConfig.status !== 'configured') return null;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('display_name')
    .eq('id', data.user.id)
    .maybeSingle();

  return {
    id: data.user.id,
    email: data.user.email ?? '',
    displayName: profile?.display_name ?? data.user.email ?? 'You',
  };
});

/** Family data is loaded only after TOTP. AAL1 sessions stop here. */
export async function requireProtectedSession(next = '/'): Promise<void> {
  if (supabaseConfig.status !== 'configured') return;
  const supabase = await createSupabaseServerClient();
  const assurance = await readAssurance(supabase);
  if (assurance === 'signed_out') redirect('/login');
  if (assurance !== 'protected') redirect(mfaPath(assurance, next));
}

export const getWorkspace = cache(async (): Promise<Workspace | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  await requireProtectedSession();

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('family_memberships')
    .select(
      'id, family_id, member_id, joined_at, role:roles(id, kind, name), family:families(name, base_currency), member:family_members(display_name)',
    )
    .eq('user_id', user.id)
    .eq('status', 'active')
    .order('joined_at');
  if (error) throw new Error('Could not load your family workspaces');

  const memberships: WorkspaceMembership[] = (data ?? []).flatMap((row) =>
    row.role && row.family && row.member
      ? [
          {
            membershipId: row.id,
            familyId: row.family_id,
            familyName: row.family.name,
            baseCurrency: row.family.base_currency,
            memberId: row.member_id,
            memberName: row.member.display_name,
            role: row.role,
          },
        ]
      : [],
  );

  const preferred = (await cookies()).get(ACTIVE_FAMILY_COOKIE)?.value;
  const active = memberships.find((m) => m.familyId === preferred) ?? memberships[0] ?? null;

  let permissions = new Set<Permission>();
  if (active) {
    const { data: granted } = await supabase.rpc('get_my_permissions', {
      p_family_id: active.familyId,
    });
    permissions = new Set(
      (granted ?? []).filter((p): p is Permission =>
        (PERMISSIONS as readonly string[]).includes(p),
      ),
    );
  }

  return { user, memberships, active, permissions };
});

/** For pages that need a signed-in user but not necessarily a family. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}

/** For pages inside a family workspace. */
export async function requireWorkspace(): Promise<Workspace & { active: WorkspaceMembership }> {
  const workspace = await getWorkspace();
  if (!workspace) redirect('/login');
  if (!workspace.active) redirect('/onboarding');
  return workspace as Workspace & { active: WorkspaceMembership };
}
