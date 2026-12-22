import {
  addPersonSchema,
  authConfirmUrl,
  createDocumentSchema,
  customRoleSchema,
  familySettingsSchema,
  fieldErrors,
  invitationSchema,
  invitationUrl,
  documentGrantSchema,
  documentIdSchema,
  documentManagerSchema,
  documentOwnersSchema,
  documentPrivacySchema,
  grantIdSchema,
  parseDocumentTags,
  createReminderSchema,
  familyReminderSettingsSchema,
  notificationIdSchema,
  parseNoticeOffsets,
  reminderGrantSchema,
  reminderIdSchema,
  reminderManagerSchema,
  reminderOwnersSchema,
  reminderPrivacySchema,
  rescheduleReminderSchema,
  updateReminderSchema,
  profileSchema,
  updateDocumentMetadataSchema,
  updateDocumentSchema,
  userFacingDatabaseError,
  uuidSchema as idSchema,
  versionIdSchema,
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

export async function updateDocument(input: {
  documentId: string;
  title: string;
  category: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = updateDocumentSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('update_document', {
    p_document_id: parsed.data.documentId,
    p_title: parsed.data.title,
    p_category: parsed.data.category,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Document details saved.' };
}

export async function updateDocumentMetadata(input: {
  documentId: string;
  description: string;
  tags: string;
  expiresOn: string;
  renewalOn: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = updateDocumentMetadataSchema.safeParse({
    ...input,
    tags: parseDocumentTags(input.tags),
  });
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('set_document_metadata', {
    p_document_id: parsed.data.documentId,
    p_description: parsed.data.description,
    p_tags: parsed.data.tags,
    p_expires_on: parsed.data.expiresOn,
    p_renewal_on: parsed.data.renewalOn,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Metadata saved.' };
}

export async function setDocumentPrivacy(input: {
  documentId: string;
  privacy: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = documentPrivacySchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('set_document_privacy', {
    p_document_id: parsed.data.documentId,
    p_privacy: parsed.data.privacy,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Privacy updated.' };
}

export async function setDocumentOwners(input: {
  documentId: string;
  ownerMemberIds: string[];
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = documentOwnersSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('set_document_owners', {
    p_document_id: parsed.data.documentId,
    p_owner_member_ids: parsed.data.ownerMemberIds,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Owners updated.' };
}

export async function setDocumentManager(input: {
  documentId: string;
  memberId: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = documentManagerSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('set_document_manager', {
    p_document_id: parsed.data.documentId,
    p_member_id: parsed.data.memberId,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Manager updated.' };
}

export async function grantDocumentAccess(input: {
  documentId: string;
  granteeMemberId: string;
  accessLevel: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = documentGrantSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('grant_record_access', {
    p_record_type: 'document',
    p_record_id: parsed.data.documentId,
    p_grantee_member_id: parsed.data.granteeMemberId,
    p_access_level: parsed.data.accessLevel,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Access granted.' };
}

export async function revokeDocumentAccess(grantId: string): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = grantIdSchema.safeParse({ grantId });
  if (!parsed.success) return INVALID;
  const { error } = await supabase.rpc('revoke_record_access', { p_grant_id: parsed.data.grantId });
  if (error) return failed(error);
  return { ok: true, message: 'Access revoked.' };
}

export async function archiveDocument(documentId: string): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = documentIdSchema.safeParse({ documentId });
  if (!parsed.success) return INVALID;
  const { error } = await supabase.rpc('archive_document', {
    p_document_id: parsed.data.documentId,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Document archived.' };
}

export async function setCurrentDocumentVersion(input: {
  documentId: string;
  versionId: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = versionIdSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  const { error } = await supabase.rpc('set_current_document_version', {
    p_document_id: parsed.data.documentId,
    p_version_id: parsed.data.versionId,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Current version updated.' };
}

export async function createReminder(input: {
  familyId: string;
  title: string;
  kind: string;
  dueOn: string;
  description: string;
  dueTime: string;
  timezone: string;
  privacy: string;
  ownerMemberIds: string[];
  assignedToMemberId: string;
  noticeOffsets: number[];
}): Promise<ActionResult<{ reminderId: string }>> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = createReminderSchema.safeParse({
    ...input,
    noticeOffsets: parseNoticeOffsets(input.noticeOffsets),
  });
  if (!parsed.success) return invalidFields(parsed.error);
  const { data: reminderId, error } = await supabase.rpc('create_reminder', {
    p_family_id: parsed.data.familyId,
    p_title: parsed.data.title,
    p_kind: parsed.data.kind,
    p_due_on: parsed.data.dueOn,
    p_description: parsed.data.description,
    p_due_time: parsed.data.dueTime,
    p_timezone: parsed.data.timezone,
    p_privacy: parsed.data.privacy,
    p_owner_member_ids: parsed.data.ownerMemberIds,
    p_assigned_to_member_id: parsed.data.assignedToMemberId,
    p_notice_offsets: parsed.data.noticeOffsets,
  });
  if (error || !reminderId) return failed(error);
  return { ok: true, data: { reminderId } };
}

export async function updateReminder(input: {
  reminderId: string;
  title: string;
  kind: string;
  description: string;
  dueTime: string;
  timezone: string;
  assignedToMemberId: string;
  noticeOffsets: number[];
  dueOn?: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = updateReminderSchema.safeParse({
    ...input,
    noticeOffsets: parseNoticeOffsets(input.noticeOffsets),
    dueOn: input.dueOn?.trim() ? input.dueOn : undefined,
  });
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('update_reminder', {
    p_reminder_id: parsed.data.reminderId,
    p_title: parsed.data.title,
    p_kind: parsed.data.kind,
    p_description: parsed.data.description,
    p_due_time: parsed.data.dueTime,
    p_timezone: parsed.data.timezone,
    p_assigned_to_member_id: parsed.data.assignedToMemberId,
    p_notice_offsets: parsed.data.noticeOffsets,
  });
  if (error) return failed(error);
  if (parsed.data.dueOn) {
    const rescheduled = rescheduleReminderSchema.safeParse({
      reminderId: parsed.data.reminderId,
      dueOn: parsed.data.dueOn,
    });
    if (!rescheduled.success) return invalidFields(rescheduled.error);
    const result = await supabase.rpc('reschedule_reminder', {
      p_reminder_id: rescheduled.data.reminderId,
      p_due_on: rescheduled.data.dueOn,
    });
    if (result.error) return failed(result.error);
  }
  return { ok: true, message: 'Reminder saved.' };
}

async function reminderLifecycle(
  reminderId: string,
  rpc: 'complete_reminder' | 'dismiss_reminder' | 'reopen_reminder' | 'cancel_reminder',
  message: string,
): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = reminderIdSchema.safeParse({ reminderId });
  if (!parsed.success) return INVALID;
  const { error } = await supabase.rpc(rpc, { p_reminder_id: parsed.data.reminderId });
  if (error) return failed(error);
  return { ok: true, message };
}

export async function completeReminder(reminderId: string): Promise<ActionResult> {
  return reminderLifecycle(
    reminderId,
    'complete_reminder',
    'Marked complete. The source record was not changed.',
  );
}

export async function dismissReminder(reminderId: string): Promise<ActionResult> {
  return reminderLifecycle(reminderId, 'dismiss_reminder', 'Reminder dismissed.');
}

export async function reopenReminder(reminderId: string): Promise<ActionResult> {
  return reminderLifecycle(reminderId, 'reopen_reminder', 'Reminder reopened.');
}

export async function cancelReminder(reminderId: string): Promise<ActionResult> {
  return reminderLifecycle(reminderId, 'cancel_reminder', 'Reminder cancelled. History is kept.');
}

export async function setReminderPrivacy(input: {
  reminderId: string;
  privacy: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = reminderPrivacySchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('set_reminder_privacy', {
    p_reminder_id: parsed.data.reminderId,
    p_privacy: parsed.data.privacy,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Privacy updated.' };
}

export async function setReminderOwners(input: {
  reminderId: string;
  ownerMemberIds: string[];
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = reminderOwnersSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('set_reminder_owners', {
    p_reminder_id: parsed.data.reminderId,
    p_owner_member_ids: parsed.data.ownerMemberIds,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Owners updated.' };
}

export async function setReminderManager(input: {
  reminderId: string;
  memberId: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = reminderManagerSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('set_reminder_manager', {
    p_reminder_id: parsed.data.reminderId,
    p_member_id: parsed.data.memberId,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Manager updated.' };
}

export async function grantReminderAccess(input: {
  reminderId: string;
  granteeMemberId: string;
  accessLevel: string;
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = reminderGrantSchema.safeParse(input);
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('grant_record_access', {
    p_record_type: 'reminder',
    p_record_id: parsed.data.reminderId,
    p_grantee_member_id: parsed.data.granteeMemberId,
    p_access_level: parsed.data.accessLevel,
  });
  if (error) return failed(error);
  return {
    ok: true,
    message: 'Access granted. Assignment still does not grant visibility.',
  };
}

export async function markNotificationRead(notificationId: string): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = notificationIdSchema.safeParse({ notificationId });
  if (!parsed.success) return INVALID;
  const { error } = await supabase.rpc('mark_notification_read', {
    p_notification_id: parsed.data.notificationId,
  });
  if (error) return failed(error);
  return { ok: true };
}

export async function updateFamilyReminderSettings(input: {
  familyId: string;
  timezone: string;
  dueSoonDays: string | number;
  noticeHour: string | number;
  noticeOffsets: number[];
}): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = familyReminderSettingsSchema.safeParse({
    ...input,
    noticeOffsets: parseNoticeOffsets(input.noticeOffsets),
  });
  if (!parsed.success) return invalidFields(parsed.error);
  const { error } = await supabase.rpc('update_family_reminder_settings', {
    p_family_id: parsed.data.familyId,
    p_timezone: parsed.data.timezone,
    p_due_soon_days: parsed.data.dueSoonDays,
    p_notice_hour: parsed.data.noticeHour,
    p_notice_offsets: parsed.data.noticeOffsets,
  });
  if (error) return failed(error);
  return { ok: true, message: 'Reminder settings saved.' };
}

export async function revokeReminderAccess(grantId: string): Promise<ActionResult> {
  if (!supabase) return NOT_SIGNED_IN;
  const parsed = grantIdSchema.safeParse({ grantId });
  if (!parsed.success) return INVALID;
  const { error } = await supabase.rpc('revoke_record_access', { p_grant_id: parsed.data.grantId });
  if (error) return failed(error);
  return { ok: true, message: 'Access revoked.' };
}
