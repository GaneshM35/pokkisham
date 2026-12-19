import 'server-only';
import { orderRoles, type RoleSummary } from '@pokkisham/business-logic';
import type { Permission } from '@pokkisham/shared-types';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export type FamilyRole = RoleSummary;
export { assignableRoles } from '@pokkisham/business-logic';

/** System roles plus this family's custom roles, in a stable order. */
export async function loadFamilyRoles(familyId: string): Promise<FamilyRole[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('roles')
    .select('id, kind, name, description, family_id, created_at, role_permissions(permission_key)')
    .or(`family_id.is.null,family_id.eq.${familyId}`)
    .order('created_at');
  if (error) throw new Error('Could not load roles');

  return orderRoles(
    (data ?? []).map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      description: r.description,
      isCustom: r.family_id !== null,
      permissions: r.role_permissions.map((p) => p.permission_key as Permission),
    })),
  );
}
