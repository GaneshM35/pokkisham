'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { invitationTokenSchema } from '@pokkisham/validation';
import { databaseErrorState, type ActionState } from '@/lib/action-state';
import { setActiveFamily } from '@/lib/active-family';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function acceptInvitation(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const token = invitationTokenSchema.safeParse(formData.get('token'));
  if (!token.success) return { status: 'error', message: 'This invitation link is not valid.' };

  const supabase = await createSupabaseServerClient();
  const { data: familyId, error } = await supabase.rpc('accept_invitation', {
    p_token: token.data,
  });
  if (error || !familyId) return databaseErrorState(error);

  await setActiveFamily(familyId);
  revalidatePath('/', 'layout');
  redirect('/family');
}
