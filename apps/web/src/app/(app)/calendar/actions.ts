'use server';

import { revalidatePath } from 'next/cache';
import {
  createReminderSchema,
  grantIdSchema,
  parseNoticeOffsets,
  reminderGrantSchema,
  reminderIdSchema,
  reminderManagerSchema,
  reminderOwnersSchema,
  reminderPrivacySchema,
  rescheduleReminderSchema,
  updateReminderSchema,
} from '@pokkisham/validation';
import {
  databaseErrorState,
  fieldErrorState,
  formValues,
  type ActionState,
} from '@/lib/action-state';
import { createSupabaseServerClient } from '@/lib/supabase/server';

function ownerIds(formData: FormData): string[] {
  return formData
    .getAll('ownerMemberIds')
    .filter((value): value is string => typeof value === 'string');
}

function revalidateReminder(reminderId: string) {
  revalidatePath('/');
  revalidatePath('/calendar');
  revalidatePath(`/calendar/${reminderId}`);
  revalidatePath(`/calendar/${reminderId}/edit`);
}

export async function createReminder(
  _prev: ActionState<{ reminderId: string }>,
  formData: FormData,
): Promise<ActionState<{ reminderId: string }>> {
  const parsed = createReminderSchema.safeParse({
    ...formValues(formData),
    ownerMemberIds: ownerIds(formData),
    noticeOffsets: parseNoticeOffsets(formData.getAll('noticeOffsets')),
  });
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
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
  if (error || !reminderId) return databaseErrorState(error);
  revalidatePath('/');
  revalidatePath('/calendar');
  return { status: 'success', data: { reminderId } };
}

export async function updateReminder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const dueOn = String(formData.get('dueOn') ?? '').trim();
  const parsed = updateReminderSchema.safeParse({
    ...formValues(formData),
    noticeOffsets: parseNoticeOffsets(formData.getAll('noticeOffsets')),
    dueOn: dueOn || undefined,
  });
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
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
  if (error) return databaseErrorState(error);
  if (parsed.data.dueOn) {
    const rescheduled = rescheduleReminderSchema.safeParse({
      reminderId: parsed.data.reminderId,
      dueOn: parsed.data.dueOn,
    });
    if (!rescheduled.success) return fieldErrorState(rescheduled.error);
    const result = await supabase.rpc('reschedule_reminder', {
      p_reminder_id: rescheduled.data.reminderId,
      p_due_on: rescheduled.data.dueOn,
    });
    if (result.error) return databaseErrorState(result.error);
  }
  revalidateReminder(parsed.data.reminderId);
  return { status: 'success', message: 'Reminder saved.' };
}

async function reminderAction(
  formData: FormData,
  rpc: 'complete_reminder' | 'dismiss_reminder' | 'reopen_reminder' | 'cancel_reminder',
  message: string,
): Promise<ActionState> {
  const parsed = reminderIdSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc(rpc, { p_reminder_id: parsed.data.reminderId });
  if (error) return databaseErrorState(error);
  revalidateReminder(parsed.data.reminderId);
  return { status: 'success', message };
}

export async function completeReminder(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return reminderAction(
    formData,
    'complete_reminder',
    'Marked complete. The source record was not changed.',
  );
}

export async function dismissReminder(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return reminderAction(formData, 'dismiss_reminder', 'Reminder dismissed.');
}

export async function reopenReminder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return reminderAction(formData, 'reopen_reminder', 'Reminder reopened.');
}

export async function cancelReminder(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return reminderAction(formData, 'cancel_reminder', 'Reminder cancelled. History is kept.');
}

export async function setReminderPrivacy(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = reminderPrivacySchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_reminder_privacy', {
    p_reminder_id: parsed.data.reminderId,
    p_privacy: parsed.data.privacy,
  });
  if (error) return databaseErrorState(error);
  revalidateReminder(parsed.data.reminderId);
  return { status: 'success', message: 'Privacy updated.' };
}

export async function setReminderOwners(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = reminderOwnersSchema.safeParse({
    reminderId: formData.get('reminderId'),
    ownerMemberIds: ownerIds(formData),
  });
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_reminder_owners', {
    p_reminder_id: parsed.data.reminderId,
    p_owner_member_ids: parsed.data.ownerMemberIds,
  });
  if (error) return databaseErrorState(error);
  revalidateReminder(parsed.data.reminderId);
  return { status: 'success', message: 'Owners updated.' };
}

export async function setReminderManager(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = reminderManagerSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('set_reminder_manager', {
    p_reminder_id: parsed.data.reminderId,
    p_member_id: parsed.data.memberId,
  });
  if (error) return databaseErrorState(error);
  revalidateReminder(parsed.data.reminderId);
  return { status: 'success', message: 'Manager updated.' };
}

export async function grantReminderAccess(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = reminderGrantSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('grant_record_access', {
    p_record_type: 'reminder',
    p_record_id: parsed.data.reminderId,
    p_grantee_member_id: parsed.data.granteeMemberId,
    p_access_level: parsed.data.accessLevel,
  });
  if (error) return databaseErrorState(error);
  revalidateReminder(parsed.data.reminderId);
  return {
    status: 'success',
    message: 'Access granted. Assignment still does not grant visibility.',
  };
}

export async function revokeReminderAccess(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = grantIdSchema.safeParse(formValues(formData));
  const reminderId = String(formData.get('reminderId') ?? '');
  if (!parsed.success) return fieldErrorState(parsed.error);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('revoke_record_access', { p_grant_id: parsed.data.grantId });
  if (error) return databaseErrorState(error);
  if (reminderId) revalidateReminder(reminderId);
  return { status: 'success', message: 'Access revoked.' };
}
