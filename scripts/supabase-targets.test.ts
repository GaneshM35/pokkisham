import { describe, expect, it } from 'vitest';
import {
  TargetError,
  assertDevelopmentDeploy,
  hostedTestTarget,
  parseTargets,
  refFromSupabaseUrl,
  resolveTarget,
} from './supabase-targets.mjs';

const DEV = 'aaaaaaaaaaaaaaaaaaaa';
const PROD = 'bbbbbbbbbbbbbbbbbbbb';
const both = JSON.stringify({ development: { projectRef: DEV }, production: { projectRef: PROD } });

describe('parseTargets', () => {
  it('reads the configured refs and skips empty ones', () => {
    expect(parseTargets(both)).toEqual({ development: DEV, production: PROD });
    expect(
      parseTargets(JSON.stringify({ development: { projectRef: DEV }, production: {} })),
    ).toEqual({ development: DEV });
  });

  it('refuses development and production sharing one project', () => {
    const same = JSON.stringify({
      development: { projectRef: DEV },
      production: { projectRef: DEV },
    });
    expect(() => parseTargets(same)).toThrow(/must be separate/);
  });

  it('rejects malformed refs and files', () => {
    expect(() => parseTargets('{')).toThrow(TargetError);
    expect(() =>
      parseTargets(JSON.stringify({ development: { projectRef: 'https://x.supabase.co' } })),
    ).toThrow(/not a Supabase project ref/);
  });
});

describe('resolveTarget', () => {
  const targets = parseTargets(both);

  it('requires an explicit, known, configured target', () => {
    expect(() => resolveTarget(targets, undefined)).toThrow(/explicitly/);
    expect(() => resolveTarget(targets, 'prod')).toThrow(/Unknown target/);
    expect(() => resolveTarget({ development: DEV }, 'production')).toThrow(/No project ref/);
    expect(resolveTarget(targets, 'production')).toBe(PROD);
  });
});

describe('assertDevelopmentDeploy', () => {
  it('allows development and refuses every other target', () => {
    expect(() => assertDevelopmentDeploy('development')).not.toThrow();
    expect(() => assertDevelopmentDeploy('production')).toThrow(/development only/);
    expect(() => assertDevelopmentDeploy(undefined)).toThrow(/development only/);
  });
});

describe('hostedTestTarget', () => {
  const targets = parseTargets(both);

  it('runs only when the app URL is the development project', () => {
    expect(hostedTestTarget(targets, `https://${DEV}.supabase.co`)).toBe(DEV);
  });

  it('refuses the production project, another project or no project', () => {
    expect(() => hostedTestTarget(targets, `https://${PROD}.supabase.co`)).toThrow(
      /production project/,
    );
    expect(() => hostedTestTarget(targets, `https://${'c'.repeat(20)}.supabase.co`)).toThrow(
      /different project/,
    );
    expect(() => hostedTestTarget(targets, '')).toThrow(/no hosted Supabase project/);
  });

  it('refuses when no development target is configured', () => {
    expect(() => hostedTestTarget({ production: PROD }, `https://${PROD}.supabase.co`)).toThrow(
      /No project ref configured for "development"/,
    );
  });
});

describe('refFromSupabaseUrl', () => {
  it('only accepts *.supabase.co hosts', () => {
    expect(refFromSupabaseUrl(`https://${DEV}.supabase.co/`)).toBe(DEV);
    expect(refFromSupabaseUrl(`https://${DEV}.supabase.co.evil.test`)).toBeNull();
    expect(refFromSupabaseUrl('http://127.0.0.1:54321')).toBeNull();
  });
});
