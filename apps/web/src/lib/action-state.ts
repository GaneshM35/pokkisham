import type { z } from 'zod';
import { fieldErrors, userFacingDatabaseError } from '@pokkisham/validation';

export type ActionState<T = undefined> =
  | { status: 'idle' }
  | { status: 'error'; message: string; fieldErrors?: Record<string, string> }
  | { status: 'success'; message?: string; data?: T };

export const IDLE: ActionState = { status: 'idle' };

export function fieldErrorState(error: z.ZodError): ActionState<never> {
  return {
    status: 'error',
    message: 'Please check the highlighted fields.',
    fieldErrors: fieldErrors(error.issues),
  };
}

/** See `userFacingDatabaseError`: internals are never echoed to the browser. */
export function databaseErrorState(
  error: { code?: string; message?: string } | null,
): ActionState<never> {
  return { status: 'error', message: userFacingDatabaseError(error) };
}

export function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === 'string' && !key.startsWith('$ACTION')) values[key] = value;
  }
  return values;
}
