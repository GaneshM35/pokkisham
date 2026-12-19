'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { addPersonSchema, invitationSchema, invitationUrl } from '@pokkisham/validation';
import {
  databaseErrorState,
  fieldErrorState,
  formValues,
  type ActionState,
} from '@/lib/action-state';
import { siteUrl } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Every action here is a thin wrapper around an RPC. The database checks the
 * caller's permissions, enforces invariants and writes the audit log; these
 * functions only validate input shape and translate errors.
 */

export interface InviteResult {
  link: string;
  email: string;
  expiresAt: string;
}

export async function createInvitation(
  _prev: ActionState<InviteResult>,
  formData: FormData,
): Promise<ActionState<InviteResult>> {
  const parsed = invitationSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('create_invitation', {
    p_family_id: parsed.data.familyId,
    p_email: parsed.data.email,
    p_role_id: parsed.data.roleId,
    p_member_id: parsed.data.memberId,
    p_display_name: parsed.data.displayName,
    p_relationship: parsed.data.relationship,
  });
  const row = data?.[0];
  if (error || !row) return databaseErrorState(error);

  revalidatePath('/family');
  return {
    status: 'success',
    message: 'Invitation created.',
    data: {
      link: invitationUrl(siteUrl(), row.invite_token),
      email: parsed.data.email,
      expiresAt: row.invite_expires_at,
    },
  };
}

export async function addPerson(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = addPersonSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('add_family_member', {
    p_family_id: parsed.data.familyId,
    p_display_name: parsed.data.displayName,
    p_relationship: parsed.data.relationship,
  });
  if (error) return databaseErrorState(error);

  revalidatePath('/family');
  return { status: 'success', message: `${parsed.data.displayName} was added.` };
}

const idSchema = z.uuid();

export async function revokeInvitation(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = idSchema.safeParse(formData.get('invitationId'));
  if (!id.success) return { status: 'error', message: 'Invalid request.' };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('revoke_invitation', { p_invitation_id: id.data });
  if (error) return databaseErrorState(error);

  revalidatePath('/family');
  return { status: 'success', message: 'Invitation cancelled.' };
}

export async function changeMemberRole(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const membershipId = idSchema.safeParse(formData.get('membershipId'));
  const roleId = idSchema.safeParse(formData.get('roleId'));
  if (!membershipId.success || !roleId.success) {
    return { status: 'error', message: 'Invalid request.' };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('change_member_role', {
    p_membership_id: membershipId.data,
    p_role_id: roleId.data,
  });
  if (error) return databaseErrorState(error);

  revalidatePath('/family');
  return { status: 'success', message: 'Role updated.' };
}

export async function revokeMembership(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const membershipId = idSchema.safeParse(formData.get('membershipId'));
  if (!membershipId.success) return { status: 'error', message: 'Invalid request.' };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('revoke_membership', {
    p_membership_id: membershipId.data,
  });
  if (error) return databaseErrorState(error);

  revalidatePath('/family');
  return {
    status: 'success',
    message: 'Access removed. Their records and ownership are unchanged.',
  };
}

export async function leaveFamily(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const familyId = idSchema.safeParse(formData.get('familyId'));
  if (!familyId.success) return { status: 'error', message: 'Invalid request.' };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('leave_family', { p_family_id: familyId.data });
  if (error) return databaseErrorState(error);

  revalidatePath('/', 'layout');
  redirect('/');
}
