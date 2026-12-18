'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createFamilySchema } from '@pokkisham/validation';
import {
  databaseErrorState,
  fieldErrorState,
  formValues,
  type ActionState,
} from '@/lib/action-state';
import { setActiveFamily } from '@/lib/active-family';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function createFamily(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = createFamilySchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { data: familyId, error } = await supabase.rpc('create_family', {
    p_name: parsed.data.familyName,
    p_display_name: parsed.data.displayName,
    p_relationship: parsed.data.relationship,
  });
  if (error || !familyId) return databaseErrorState(error);

  await setActiveFamily(familyId);
  revalidatePath('/', 'layout');
  redirect('/family');
}
