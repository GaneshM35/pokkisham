'use server';
import { loadEquity, submitEquity, type Operation, type Inputs } from '@pokkisham/api-client';
import { requireWorkspace } from '@/lib/workspace';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
export async function save(family: string, id: string, op: Operation, values: Inputs) {
  const { active } = await requireWorkspace();
  if (active.familyId !== family) return false;
  try {
    const c = await createSupabaseServerClient();
    const state = await loadEquity(c, family, id);
    if (id && state.detail?.account.id !== id) return false;
    await submitEquity(c, state, op, values);
  } catch {
    return false;
  }
  revalidatePath('/investments');
  return true;
}
