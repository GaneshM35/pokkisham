import { describe, expect, it } from 'vitest';
import type {
  AssetClass,
  AssetHolding,
  FamilyMember,
  FxRateTable,
  Liability,
  Money,
  Ownership,
} from '@pokkisham/shared-types';
import { dec } from './decimal';
import { sumMoney } from './money';
import { validateOwnership } from './ownership';
import {
  calculateAllocation,
  calculateMemberBreakdown,
  calculateNetWorth,
  summarizeInvestments,
} from './portfolio';

const FAMILY = 'fam-1';
const fx: FxRateTable = { base: 'INR', asOf: '2026-12-01', rates: { USD: '80' } };
const ctx = { baseCurrency: 'INR' as const, fx };

const members: FamilyMember[] = [
  {
    id: 'a',
    familyId: FAMILY,
    displayName: 'A',
    relationship: 'Self',
    linkedUserId: 'u-a',
    role: 'admin',
  },
  {
    id: 'b',
    familyId: FAMILY,
    displayName: 'B',
    relationship: 'Spouse',
    linkedUserId: null,
    role: null,
  },
];

const inr = (amount: string): Money => ({ amount, currency: 'INR' });
const solo = (memberId: string): Ownership[] => [{ memberId, sharePercent: '100' }];
const joint: Ownership[] = [
  { memberId: 'a', sharePercent: '50' },
  { memberId: 'b', sharePercent: '50' },
];

let seq = 0;
function asset(
  assetClass: AssetClass,
  invested: Money,
  current: Money,
  owners: Ownership[],
): AssetHolding {
  seq += 1;
  return {
    id: `asset-${seq}`,
    familyId: FAMILY,
    owners,
    managedByMemberId: 'a',
    privacy: 'family',
    name: `Asset ${seq}`,
    assetClass,
    investedAmount: invested,
    currentValue: current,
    valuationDate: '2026-12-01',
  };
}

const assets: AssetHolding[] = [
  asset('mutual_fund', inr('100000'), inr('150000'), solo('a')),
  asset(
    'us_equity',
    { amount: '1000', currency: 'USD' },
    { amount: '1500', currency: 'USD' },
    solo('b'),
  ),
  asset('fixed_deposit', inr('200000'), inr('200000'), joint),
  asset('real_estate', inr('5000000'), inr('6000000'), joint),
];

const liabilities: Liability[] = [
  {
    id: 'loan-1',
    familyId: FAMILY,
    owners: joint,
    managedByMemberId: 'a',
    privacy: 'family',
    name: 'Home loan',
    kind: 'home_loan',
    outstanding: inr('2000000'),
    asOf: '2026-12-01',
  },
];

describe('calculateNetWorth', () => {
  it('is total assets minus total liabilities, with explicit FX conversion', () => {
    const result = calculateNetWorth(assets, liabilities, ctx);
    // 150000 + (1500 × 80) + 200000 + 6000000
    expect(result.totalAssets).toEqual(inr('6470000'));
    expect(result.totalLiabilities).toEqual(inr('2000000'));
    expect(result.netWorth).toEqual(inr('4470000'));
  });

  it('restricts to a member’s legal share when scoped', () => {
    const result = calculateNetWorth(assets, liabilities, { ...ctx, memberId: 'a' });
    // 150000 + 100000 + 3000000 − 1000000
    expect(result.netWorth).toEqual(inr('2250000'));
  });
});

describe('summarizeInvestments', () => {
  it('excludes non-investment assets and reports absolute return on cost', () => {
    const result = summarizeInvestments(assets, ctx);
    expect(result.holdingCount).toBe(3);
    expect(result.currentValue).toEqual(inr('470000'));
    expect(result.investedAmount).toEqual(inr('380000'));
    expect(result.absoluteReturn).toEqual(inr('90000'));
    expect(dec(result.absoluteReturnPercent ?? '0').toFixed(4)).toBe('23.6842');
  });

  it('returns null percent when nothing is invested', () => {
    expect(summarizeInvestments([], ctx).absoluteReturnPercent).toBeNull();
  });
});

describe('calculateAllocation', () => {
  it('groups by asset class, sorts by value and sums to 100%', () => {
    const slices = calculateAllocation(assets, ctx);
    expect(slices.map((s) => s.assetClass)).toEqual([
      'real_estate',
      'fixed_deposit',
      'mutual_fund',
      'us_equity',
    ]);
    const totalPercent = slices.reduce((acc, s) => acc.plus(dec(s.percent)), dec('0'));
    expect(totalPercent.toDecimalPlaces(10).toString()).toBe('100');
  });

  it('can be limited to investments', () => {
    const slices = calculateAllocation(assets, { ...ctx, investmentsOnly: true });
    expect(slices.some((s) => s.assetClass === 'real_estate')).toBe(false);
  });
});

describe('calculateMemberBreakdown', () => {
  it('apportions joint records so members sum exactly to the family total (no double counting)', () => {
    const breakdown = calculateMemberBreakdown(members, assets, liabilities, ctx);
    const family = calculateNetWorth(assets, liabilities, ctx);
    expect(
      sumMoney(
        breakdown.map((m) => m.netWorth),
        'INR',
      ),
    ).toEqual(family.netWorth);
    expect(
      sumMoney(
        breakdown.map((m) => m.totalAssets),
        'INR',
      ),
    ).toEqual(family.totalAssets);
  });
});

describe('validateOwnership', () => {
  it('accepts shares totalling exactly 100', () => {
    expect(validateOwnership(joint)).toEqual([]);
    expect(
      validateOwnership([
        { memberId: 'a', sharePercent: '33.3333' },
        { memberId: 'b', sharePercent: '66.6667' },
      ]),
    ).toEqual([]);
  });

  it('flags empty, duplicate, out-of-range and mis-totalled owner lists', () => {
    expect(validateOwnership([])).toEqual(['no_owners']);
    expect(validateOwnership([{ memberId: 'a', sharePercent: '60' }])).toContain(
      'shares_do_not_total_100',
    );
    expect(
      validateOwnership([
        { memberId: 'a', sharePercent: '50' },
        { memberId: 'a', sharePercent: '50' },
      ]),
    ).toContain('duplicate_owner');
    expect(
      validateOwnership([
        { memberId: 'a', sharePercent: '0' },
        { memberId: 'b', sharePercent: '100' },
      ]),
    ).toContain('share_out_of_range');
  });
});
