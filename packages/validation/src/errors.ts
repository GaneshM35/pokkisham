/**
 * Turns a Postgres/PostgREST error into a message safe to show. Messages we
 * raise deliberately (business rules, authorization) pass through; anything
 * else becomes generic so internals are never echoed to users.
 */
const USER_FACING_CODES = new Set(['P0001', 'P0002', '42501', '22023', '28000']);

export function userFacingDatabaseError(error: { code?: string; message?: string } | null): string {
  if (error?.code && USER_FACING_CODES.has(error.code) && error.message) return error.message;
  if (error?.code === '23505') return 'That already exists.';
  if (error?.code === '23514' || error?.code === '23502') {
    return 'Please check the values you entered.';
  }
  return 'Something went wrong. Please try again.';
}

/** First message per field, keyed by the field name. */
export function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    errors[key] ??= issue.message;
  }
  return errors;
}
