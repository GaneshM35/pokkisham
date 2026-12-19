import { describe, expect, it } from 'vitest';
import { environmentNotice, readAppEnvironment } from './env';
import { fieldErrors, userFacingDatabaseError } from './errors';
import { authConfirmUrl, invitationUrl, normaliseSiteUrl } from './links';

describe('userFacingDatabaseError', () => {
  it('passes through deliberate business-rule and authorization messages', () => {
    expect(userFacingDatabaseError({ code: 'P0001', message: 'Not allowed' })).toBe('Not allowed');
    expect(userFacingDatabaseError({ code: '42501', message: 'Permission denied' })).toBe(
      'Permission denied',
    );
  });

  it('never echoes internal errors', () => {
    const internal = { code: '42P01', message: 'relation "private.secret" does not exist' };
    expect(userFacingDatabaseError(internal)).toBe('Something went wrong. Please try again.');
    expect(userFacingDatabaseError(null)).toBe('Something went wrong. Please try again.');
    expect(userFacingDatabaseError({ message: 'no code' })).toBe(
      'Something went wrong. Please try again.',
    );
  });

  it('maps constraint violations to generic messages', () => {
    expect(userFacingDatabaseError({ code: '23505', message: 'key (email)=(a@b.c)' })).toBe(
      'That already exists.',
    );
    expect(userFacingDatabaseError({ code: '23514', message: 'check failed' })).toBe(
      'Please check the values you entered.',
    );
  });
});

describe('fieldErrors', () => {
  it('keeps the first message per field', () => {
    expect(
      fieldErrors([
        { path: ['email'], message: 'Required' },
        { path: ['email'], message: 'Invalid' },
        { path: [], message: 'Form-level' },
      ]),
    ).toEqual({ email: 'Required', form: 'Form-level' });
  });
});

describe('site links', () => {
  it('normalises the site URL and falls back when it is missing or unsafe', () => {
    expect(normaliseSiteUrl(' https://app.example.com/ ')).toBe('https://app.example.com');
    expect(normaliseSiteUrl(undefined)).toBe('http://localhost:3000');
    expect(normaliseSiteUrl('javascript:alert(1)')).toBe('http://localhost:3000');
    expect(normaliseSiteUrl('not a url', 'https://fallback.test')).toBe('https://fallback.test');
  });

  it('builds invitation and auth links', () => {
    expect(invitationUrl('https://app.example.com', 'abc')).toBe(
      'https://app.example.com/invite/abc',
    );
    expect(authConfirmUrl('https://app.example.com', '/reset-password?x=1')).toBe(
      'https://app.example.com/auth/confirm?next=%2Freset-password%3Fx%3D1',
    );
  });
});

describe('app environment', () => {
  it('only treats an exact "production" as production', () => {
    expect(readAppEnvironment('production')).toBe('production');
    expect(readAppEnvironment(' Production ')).toBe('production');
    expect(readAppEnvironment('preview')).toBe('preview');
    expect(readAppEnvironment(undefined)).toBe('development');
    expect(readAppEnvironment('prod')).toBe('development');
  });

  it('warns about synthetic data everywhere except production', () => {
    expect(environmentNotice('production')).toBeNull();
    expect(environmentNotice('development')).toMatch(/synthetic data only/);
    expect(environmentNotice('preview')).toMatch(/^Preview/);
  });
});
