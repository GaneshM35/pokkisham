import {
  addPersonSchema,
  authConfirmUrl,
  createDocumentSchema,
  customRoleSchema,
  familySettingsSchema,
  fieldErrors,
  invitationSchema,
  invitationUrl,
  parseDocumentTags,
  profileSchema,
  userFacingDatabaseError,
  uuidSchema as idSchema,
} from '@pokkisham/validation';
import { siteUrl } from './config';
import { supabase } from './supabase';

/**
 * Mobile counterparts of the web app's server actions. Each validates input
 * with the shared schema and calls the same RPC; the database checks
 * permissions, enforces every rule and writes the audit log.
 */
export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const NOT_SIGNED_IN: ActionResult<never> = { ok: false, message: 'You need to sign in first.' };
const INVALID: ActionResult<never> = { ok: false, message: 'Invalid request.' };

function invalidFields(error: {
  issues: { path: PropertyKey[]; message: string }[];
}): ActionResult<never> {
  return {
    ok: false,
    message: 'Please check the highlighted fields.',
    fieldErrors: fieldErrors(error.issues),
  };
}

function failed(error: { code?: string; message?: string } | null): ActionResult<never> {
  return { ok: false, message: userFacingDatabaseError(error) };
}

export interface InviteResult {
  link: string;
  email: string;
  expiresAt: string;
}

export async function createInvitation(input: {
  familyId: string;
  email: string;
  roleId: string;
  memberId: string;
  displayName: string;
  relationship: string;
}): Promise<ActionResult<InviteResult>> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = invitationSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);

  const { data, error } = await supabase.rpc('create_invitation', {
    p_family_id: parsed.data.familyId,
    p_email: parsed.data.email,
    p_role_id: parsed.data.roleId,
    p_member_id: parsed.data.memberId,
    p_display_name: parsed.data.displayName,
    p_relationship: parsed.data.relationship,
  });
  const row = data?.[0];
  if (error || !row) return failed(error);
  return {
    ok: true,
    message: 'Invitation created.',
    data: {
      link: invitationUrl(siteUrl, row.invite_token),
      email: parsed.data.email,
      expiresAt: row.invite_expires_at,
    },
  };
}

export async function addPerson(input: {
  familyId: string;
  displayName: string;
  relationship: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = addPersonSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);

  const { error } = await supabase.rpc('add_family_member', {
    p_family_id: parsed.data.familyId,
    p_display_name: parsed.data.displayName,
    p_relationship: parsed.data.relationship,
  });
  if (error) return failed(error);
  return { ok: true, message: `${parsed.data.displayName} was added.` };
}

export async function revokeInvitation(invitationId: string): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const id = idSchema.safeParse(invitationId);
  if (!id.success) return INVALID;
  const { error } = await supabase.rpc('revoke_invitation', { p_invitation_id: id.data });
  if (error) return failed(error);
  return { ok: true, message: 'Invitation cancelled.' };
}

export async function changeMemberRole(
  membershipId: string,
  roleId: string,
): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const m = idSchema.safeParse(membershipId);
  const r = idSchema.safeParse(roleId);
  if (!m.success || !r.success) return INVALID;
  const { error } = await supabase.rpc('change_member_role', {
    p_membership_id: m.data,
    p_role_id: r.data,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Role updated.' };
}

export async function revokeMembership(membershipId: string): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const m = idSchema.safeParse(membershipId);
  if (!m.success) return INVALID;
  const { error } = await supabase.rpc('revoke_membership', { p_membership_id: m.data });
  if (error) return failed(error);
  return { ok: true, message: 'Access removed. Their records and ownership are unchanged.' };
}

export async function leaveFamily(familyId: string): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const f = idSchema.safeParse(familyId);
  if (!f.success) return INVALID;
  const { error } = await supabase.rpc('leave_family', { p_family_id: f.data });
  if (error) return failed(error);
  return { ok: true, message: 'You left the family.' };
}

export async function updateProfile(
  userId: string,
  input: { displayName: string },
): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase
    .from('user_profiles')
    .update({ display_name: parsed.data.displayName })
    .eq('id', userId);
  if (error) return failed(error);
  return { ok: true, message: 'Profile saved.' };
}

/** Sends a reset link to the signed-in user's own address; it opens on the web app. */
export async function sendMyPasswordResetLink(email: string): Promise<ActionResult> {
  if (!supabase || !email) return NOT_SIGNED_IN;
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: authConfirmUrl(siteUrl, '/reset-password'),
  });
  return { ok: true, message: `We sent a password reset link to ${email}.` };
}

export async function updateFamilySettings(input: {
  familyId: string;
  familyName: string;
  baseCurrency: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = familySettingsSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('update_family', {
    p_family_id: parsed.data.familyId,
    p_name: parsed.data.familyName,
    p_base_currency: parsed.data.baseCurrency,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Workspace settings saved.' };
}

export async function createCustomRole(input: {
  familyId: string;
  name: string;
  description: string;
  permissions: string[];
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = customRoleSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('create_custom_role', {
    p_family_id: parsed.data.familyId,
    p_name: parsed.data.name,
    p_permissions: parsed.data.permissions,
    p_description: parsed.data.description,
  });
  if (error) return failed(error);
  return { ok: true, message: `Role “${parsed.data.name}” created.` };
}

export async function createDocument(input: {
  familyId: string;
  title: string;
  category: string;
  privacy: string;
  ownerMemberIds: string[];
  description: string;
  tags: string;
  expiresOn: string;
  renewalOn: string;
}): Promise<ActionResult<{ documentId: string }>> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = createDocumentSchema.safeParse({
    ...input,
    tags: parseDocumentTags(input.tags),
  });
  if (!parsed.success) return invalidFields(parsed.error);

  const { data: documentId, error } = await supabase.rpc('create_document', {
    p_family_id: parsed.data.familyId,
    p_title: parsed.data.title,
    p_category: parsed.data.category,
    p_privacy: parsed.data.privacy,
    p_owner_member_ids: parsed.data.ownerMemberIds,
  });
  if (error || !documentId) return failed(error);

  const metadata = await supabase.rpc('set_document_metadata', {
    p_document_id: documentId,
    p_description: parsed.data.description,
    p_tags: parsed.data.tags,
    p_expires_on: parsed.data.expiresOn,
    p_renewal_on: parsed.data.renewalOn,
  });
  if (metadata.error) return failed(metadata.error);
  return { ok: true, data: { documentId } };
}
