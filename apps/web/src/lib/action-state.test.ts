import { describe, expect, it } from 'vitest';
import { databaseErrorState } from './action-state';

describe('databaseErrorState', () => {
  it('passes through deliberate business-rule and authorization messages', () => {
    expect(databaseErrorState({ code: '42501', message: 'Not allowed' })).toEqual({
      status: 'error',
      message: 'Not allowed',
    });
    expect(
      databaseErrorState({
        code: 'P0001',
        message: 'A family must keep at least one Family Admin',
      }),
    ).toMatchObject({ message: 'A family must keep at least one Family Admin' });
  });

  it('never echoes unexpected database internals', () => {
    const state = databaseErrorState({
      code: 'XX000',
      message: 'relation "private.secret" does not exist',
    });
    expect(state).toEqual({ status: 'error', message: 'Something went wrong. Please try again.' });
    expect(databaseErrorState(null).status).toBe('error');
  });
});
