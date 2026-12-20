import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy, createNonce } from './csp';

describe('buildContentSecurityPolicy', () => {
  it('only allows scripts carrying the request nonce in production', () => {
    const csp = buildContentSecurityPolicy('abc123', false);
    expect(csp).toContain(`script-src 'self' 'nonce-abc123' 'strict-dynamic'`);
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain(`frame-ancestors 'none'`);
    expect(csp).toContain(`object-src 'none'`);
    expect(csp).toContain(`connect-src 'self'`);
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('adds eval only for local development', () => {
    const csp = buildContentSecurityPolicy('abc123', true);
    expect(csp).toContain(`'unsafe-eval'`);
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('creates a different nonce for every request', () => {
    expect(createNonce()).not.toBe(createNonce());
  });

  it('does not open a browser path to Supabase Storage', () => {
    const csp = buildContentSecurityPolicy('abc123', false);
    expect(csp).toContain(`connect-src 'self'`);
    expect(csp).toContain(`default-src 'self'`);
    expect(csp).not.toContain('supabase');
    expect(csp).not.toContain('https:');
  });
});
