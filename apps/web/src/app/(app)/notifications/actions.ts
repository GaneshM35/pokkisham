'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { notificationIdSchema } from '@pokkisham/validation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function openNotification(formData: FormData): Promise<void> {
  const parsed = notificationIdSchema.safeParse({
    notificationId: formData.get('notificationId'),
  });
  if (!parsed.success) redirect('/notifications');

  const supabase = await createSupabaseServerClient();
  const visible = await supabase
    .from('notifications')
    .select('id, reminder_id')
    .eq('id', parsed.data.notificationId)
    .maybeSingle();
  if (!visible.data) redirect('/notifications');

  const marked = await supabase.rpc('mark_notification_read', {
    p_notification_id: parsed.data.notificationId,
  });
  if (marked.error) redirect('/notifications');

  revalidatePath('/notifications');
  revalidatePath('/', 'layout');
  redirect(`/calendar/${visible.data.reminder_id}`);
}
