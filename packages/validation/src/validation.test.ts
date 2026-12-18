import { describe, expect, it } from 'vitest';
import { readSupabaseConfig } from './env';
import { decimalStringSchema, nonNegativeMoneySchema, ownershipListSchema } from './primitives';

describe('decimal and money schemas', () => {
  it('accepts plain decimals and rejects numbers-as-text tricks', () => {
    expect(decimalStringSchema.safeParse('1250.50').success).toBe(true);
    expect(decimalStringSchema.safeParse('1e6').success).toBe(false);
    expect(decimalStringSchema.safeParse('12,50,000').success).toBe(false);
  });

  it('rejects negative amounts and unsupported currencies', () => {
    expect(nonNegativeMoneySchema.safeParse({ amount: '-1', currency: 'INR' }).success).toBe(false);
    expect(nonNegativeMoneySchema.safeParse({ amount: '1', currency: 'EUR' }).success).toBe(false);
  });
});

describe('ownershipListSchema', () => {
  it('requires shares to total 100%', () => {
    const result = ownershipListSchema.safeParse([{ memberId: 'a', sharePercent: '70' }]);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/100%/);
  });
});

describe('readSupabaseConfig', () => {
  it('reports missing values without throwing', () => {
    expect(readSupabaseConfig({ url: undefined, publishableKey: '  ' })).toEqual({
      status: 'missing',
      missing: ['url', 'publishableKey'],
    });
  });

  it('reports invalid values by key only, never echoing them', () => {
    const result = readSupabaseConfig({
      url: 'not a url',
      publishableKey: 'sb_publishable_abcdefghijklmnop',
    });
    expect(result).toEqual({ status: 'invalid', invalid: ['url'] });
    expect(JSON.stringify(result)).not.toContain('sb_publishable');
  });

  it('accepts a valid configuration', () => {
    const result = readSupabaseConfig({
      url: 'https://abcd.supabase.co',
      publishableKey: 'sb_publishable_abcdefghijklmnop',
    });
    expect(result.status).toBe('configured');
  });
});
