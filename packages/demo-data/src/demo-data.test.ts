import { describe, expect, it } from 'vitest';
import { calculateMemberBreakdown, calculateNetWorth, sumMoney } from '@pokkisham/business-logic';
import {
  assetHoldingSchema,
  insurancePolicySummarySchema,
  liabilitySchema,
} from '@pokkisham/validation';
import { createDemoDataset } from './index';

const demo = createDemoDataset('2026-12-18');
const ctx = { baseCurrency: demo.baseCurrency, fx: demo.fx };

describe('demo dataset', () => {
  it('is explicitly flagged as sample data', () => {
    expect(demo.isDemo).toBe(true);
    expect(demo.notice).toMatch(/not connected to any real account/i);
  });

  it('passes the same validation real records will', () => {
    for (const a of demo.assets) expect(assetHoldingSchema.safeParse(a).error).toBeUndefined();
    for (const l of demo.liabilities) expect(liabilitySchema.safeParse(l).error).toBeUndefined();
    for (const p of demo.policies)
      expect(insurancePolicySummarySchema.safeParse(p).error).toBeUndefined();
  });

  it('only references members that exist', () => {
    const memberIds = new Set(demo.members.map((m) => m.id));
    const records = [...demo.assets, ...demo.liabilities, ...demo.policies];
    for (const r of records) {
      expect(memberIds.has(r.managedByMemberId)).toBe(true);
      for (const o of r.owners) expect(memberIds.has(o.memberId)).toBe(true);
    }
  });

  it('computes net worth as assets minus liabilities, with insurance cover excluded', () => {
    // INR assets 1,79,43,470 + US ETF $12,460 × 84.50 = 10,52,870 → 1,89,96,340
    // Liabilities 41,20,000 + 4,65,000 = 45,85,000
    expect(calculateNetWorth(demo.assets, demo.liabilities, ctx)).toEqual({
      totalAssets: { amount: '18996340', currency: 'INR' },
      totalLiabilities: { amount: '4585000', currency: 'INR' },
      netWorth: { amount: '14411340', currency: 'INR' },
    });
  });

  it('member breakdown reconciles to the family total', () => {
    const family = calculateNetWorth(demo.assets, demo.liabilities, ctx);
    const members = calculateMemberBreakdown(demo.members, demo.assets, demo.liabilities, ctx);
    expect(
      sumMoney(
        members.map((m) => m.netWorth),
        'INR',
      ),
    ).toEqual(family.netWorth);
  });
});
