import 'server-only';
import { GENERIC_REMINDER_NOTIFICATION } from '@pokkisham/shared-types';
import { createSupabaseServerClient } from './supabase/server';

export interface InAppNotification {
  id: string;
  reminderId: string;
  readAt: string | null;
  createdAt: string;
  occurrenceOn: string;
  message: typeof GENERIC_REMINDER_NOTIFICATION;
}

export async function loadMyNotifications(familyId: string): Promise<InAppNotification[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('notifications')
    .select('id, reminder_id, read_at, created_at, occurrence_on')
    .eq('family_id', familyId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error('Could not load notifications');
  return (data ?? []).map((row) => ({
    id: row.id,
    reminderId: row.reminder_id,
    readAt: row.read_at,
    createdAt: row.created_at,
    occurrenceOn: row.occurrence_on,
    message: GENERIC_REMINDER_NOTIFICATION,
  }));
}

export async function countUnreadNotifications(familyId: string): Promise<number> {
  const supabase = await createSupabaseServerClient();
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('family_id', familyId)
    .is('read_at', null);
  if (error) return 0;
  return count ?? 0;
}
