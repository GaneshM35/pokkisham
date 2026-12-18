import 'server-only';
import type { Permission, RoleKind } from '@pokkisham/shared-types';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export interface FamilyRole {
  id: string;
  kind: RoleKind;
  name: string;
  description: string | null;
  isCustom: boolean;
  permissions: Permission[];
}

/** System roles plus this family's custom roles, in a stable order. */
export async function loadFamilyRoles(familyId: string): Promise<FamilyRole[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('roles')
    .select('id, kind, name, description, family_id, created_at, role_permissions(permission_key)')
    .or(`family_id.is.null,family_id.eq.${familyId}`)
    .order('created_at');
  if (error) throw new Error('Could not load roles');

  const order: Record<RoleKind, number> = { admin: 0, member: 1, viewer: 2, custom: 3 };
  return (data ?? [])
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      description: r.description,
      isCustom: r.family_id !== null,
      permissions: r.role_permissions.map((p) => p.permission_key as Permission),
    }))
    .sort((a, b) => order[a.kind] - order[b.kind]);
}

/** Roles the current user may hand out: never more access than their own. */
export function assignableRoles(roles: FamilyRole[], mine: ReadonlySet<Permission>) {
  return roles.filter((r) => r.permissions.every((p) => mine.has(p)));
}
