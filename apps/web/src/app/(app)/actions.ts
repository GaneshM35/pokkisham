'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { setActiveFamily } from '@/lib/active-family';
import { getWorkspace } from '@/lib/workspace';

export async function switchFamily(formData: FormData): Promise<void> {
  const familyId = z.uuid().safeParse(formData.get('familyId'));
  const workspace = await getWorkspace();
  // Only families the user is an active member of; RLS would hide others anyway.
  if (!familyId.success || !workspace?.memberships.some((m) => m.familyId === familyId.data)) {
    return;
  }
  await setActiveFamily(familyId.data);
  revalidatePath('/', 'layout');
}
