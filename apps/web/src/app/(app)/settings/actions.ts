'use server';

import { revalidatePath } from 'next/cache';
import {
  customRoleSchema,
  familyReminderSettingsSchema,
  familySettingsSchema,
  parseNoticeOffsets,
  profileSchema,
} from '@pokkisham/validation';
import {
  databaseErrorState,
  fieldErrorState,
  formValues,
  type ActionState,
} from '@/lib/action-state';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/workspace';

export async function updateProfile(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = profileSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const user = await getCurrentUser();
  if (!user) return { status: 'error', message: 'You need to sign in first.' };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from('user_profiles')
    .update({ display_name: parsed.data.displayName })
    .eq('id', user.id);
  if (error) return databaseErrorState(error);

  revalidatePath('/', 'layout');
  return { status: 'success', message: 'Profile saved.' };
}

export async function updateFamilySettings(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = familySettingsSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('update_family', {
    p_family_id: parsed.data.familyId,
    p_name: parsed.data.familyName,
    p_base_currency: parsed.data.baseCurrency,
  });
  if (error) return databaseErrorState(error);

  revalidatePath('/', 'layout');
  return { status: 'success', message: 'Workspace settings saved.' };
}

export async function updateFamilyReminderSettings(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = familyReminderSettingsSchema.safeParse({
    ...formValues(formData),
    noticeOffsets: parseNoticeOffsets(formData.getAll('noticeOffsets')),
  });
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('update_family_reminder_settings', {
    p_family_id: parsed.data.familyId,
    p_timezone: parsed.data.timezone,
    p_due_soon_days: parsed.data.dueSoonDays,
    p_notice_hour: parsed.data.noticeHour,
    p_notice_offsets: parsed.data.noticeOffsets,
  });
  if (error) return databaseErrorState(error);

  revalidatePath('/settings');
  revalidatePath('/calendar');
  return { status: 'success', message: 'Reminder settings saved.' };
}

export async function createCustomRole(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = customRoleSchema.safeParse({
    ...formValues(formData),
    permissions: formData.getAll('permissions'),
  });
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc('create_custom_role', {
    p_family_id: parsed.data.familyId,
    p_name: parsed.data.name,
    p_permissions: parsed.data.permissions,
    p_description: parsed.data.description,
  });
  if (error) return databaseErrorState(error);

  revalidatePath('/settings');
  revalidatePath('/family');
  return { status: 'success', message: `Role “${parsed.data.name}” created.` };
}
