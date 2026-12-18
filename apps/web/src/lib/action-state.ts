import type { z } from 'zod';

export type ActionState<T = undefined> =
  | { status: 'idle' }
  | { status: 'error'; message: string; fieldErrors?: Record<string, string> }
  | { status: 'success'; message?: string; data?: T };

export const IDLE: ActionState = { status: 'idle' };

export function fieldErrorState(error: z.ZodError): ActionState<never> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    fieldErrors[key] ??= issue.message;
  }
  return { status: 'error', message: 'Please check the highlighted fields.', fieldErrors };
}

/**
 * Turns a Postgres/PostgREST error into a message safe to show. Messages we
 * raise deliberately (business rules, authorization) pass through; anything
 * else becomes generic so internals are never echoed to the browser.
 */
const USER_FACING_CODES = new Set(['P0001', 'P0002', '42501', '22023', '28000']);

export function databaseErrorState(
  error: { code?: string; message?: string } | null,
): ActionState<never> {
  if (error?.code && USER_FACING_CODES.has(error.code) && error.message) {
    return { status: 'error', message: error.message };
  }
  if (error?.code === '23505') {
    return { status: 'error', message: 'That already exists.' };
  }
  if (error?.code === '23514' || error?.code === '23502') {
    return { status: 'error', message: 'Please check the values you entered.' };
  }
  return { status: 'error', message: 'Something went wrong. Please try again.' };
}

export function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === 'string' && !key.startsWith('$ACTION')) values[key] = value;
  }
  return values;
}
