import {
  ASSET_CLASS_META,
  type AssetClass,
  type AssetHolding,
  type CurrencyCode,
  type DecimalString,
  type FamilyMember,
  type FamilyOwnedRecord,
  type FxRateTable,
  type Liability,
  type Money,
  type UUID,
} from '@pokkisham/shared-types';
import { D, dec, toDecimalString } from './decimal';
import { convertMoney, isZeroMoney, subtractMoney, sumMoney } from './money';
import { apportion } from './ownership';

export interface ValuationContext {
  baseCurrency: CurrencyCode;
  fx: FxRateTable;
  /**
   * Omit for the family's total economic exposure (each record counted once,
   * in full). Set to restrict to a member's legal share of each record.
   */
  memberId?: UUID;
}

function valueInScope(
  record: FamilyOwnedRecord,
  value: Money,
  { baseCurrency, fx, memberId }: ValuationContext,
): Money {
  const converted = convertMoney(value, baseCurrency, fx);
  return memberId === undefined ? converted : apportion(converted, record.owners, memberId);
}

function sumInScope<T extends FamilyOwnedRecord>(
  records: readonly T[],
  pick: (record: T) => Money,
  ctx: ValuationContext,
): Money {
  return sumMoney(
    records.map((r) => valueInScope(r, pick(r), ctx)),
    ctx.baseCurrency,
  );
}

function percentOf(part: Money, whole: Money): DecimalString | null {
  if (isZeroMoney(whole)) return null;
  return toDecimalString(dec(part.amount).dividedBy(dec(whole.amount)).times(100));
}

export function isInvestment(asset: AssetHolding): boolean {
  return ASSET_CLASS_META[asset.assetClass].isInvestment;
}

export interface NetWorthSummary {
  totalAssets: Money;
  totalLiabilities: Money;
  /** Total assets − total liabilities. Insurance cover is never an input. */
  netWorth: Money;
}

export function calculateNetWorth(
  assets: readonly AssetHolding[],
  liabilities: readonly Liability[],
  ctx: ValuationContext,
): NetWorthSummary {
  const totalAssets = sumInScope(assets, (a) => a.currentValue, ctx);
  const totalLiabilities = sumInScope(liabilities, (l) => l.outstanding, ctx);
  return { totalAssets, totalLiabilities, netWorth: subtractMoney(totalAssets, totalLiabilities) };
}

export interface InvestmentSummary {
  currentValue: Money;
  investedAmount: Money;
  absoluteReturn: Money;
  /**
   * Simple absolute return on cost, in percent. Not annualised and not
   * time-weighted; XIRR on dated cash flows arrives with transactions.
   */
  absoluteReturnPercent: DecimalString | null;
  holdingCount: number;
}

export function summarizeInvestments(
  assets: readonly AssetHolding[],
  ctx: ValuationContext,
): InvestmentSummary {
  const investments = assets.filter(isInvestment);
  const currentValue = sumInScope(investments, (a) => a.currentValue, ctx);
  const investedAmount = sumInScope(investments, (a) => a.investedAmount, ctx);
  const absoluteReturn = subtractMoney(currentValue, investedAmount);
  return {
    currentValue,
    investedAmount,
    absoluteReturn,
    absoluteReturnPercent: percentOf(absoluteReturn, investedAmount),
    holdingCount: investments.length,
  };
}

export interface AllocationSlice {
  assetClass: AssetClass;
  label: string;
  value: Money;
  /** Share of the total in percent, full precision. */
  percent: DecimalString;
}

export function calculateAllocation(
  assets: readonly AssetHolding[],
  ctx: ValuationContext & { investmentsOnly?: boolean },
): AllocationSlice[] {
  const scoped = ctx.investmentsOnly ? assets.filter(isInvestment) : assets;
  const byClass = new Map<AssetClass, AssetHolding[]>();
  for (const asset of scoped) {
    byClass.set(asset.assetClass, [...(byClass.get(asset.assetClass) ?? []), asset]);
  }

  const total = sumInScope(scoped, (a) => a.currentValue, ctx);
  const slices: AllocationSlice[] = [];
  for (const [assetClass, holdings] of byClass) {
    const value = sumInScope(holdings, (a) => a.currentValue, ctx);
    if (isZeroMoney(value)) continue;
    slices.push({
      assetClass,
      label: ASSET_CLASS_META[assetClass].label,
      value,
      percent: percentOf(value, total) ?? '0',
    });
  }
  return slices.sort((a, b) => dec(b.value.amount).comparedTo(dec(a.value.amount)));
}

export interface MemberWealth {
  memberId: UUID;
  displayName: string;
  totalAssets: Money;
  totalLiabilities: Money;
  netWorth: Money;
  investmentValue: Money;
  /** Share of family net worth in percent, or null when family net worth is zero or negative. */
  shareOfFamilyPercent: DecimalString | null;
}

/**
 * Splits family wealth by legal ownership share. Jointly owned records are
 * apportioned, so member net worths sum exactly to the family total.
 */
export function calculateMemberBreakdown(
  members: readonly FamilyMember[],
  assets: readonly AssetHolding[],
  liabilities: readonly Liability[],
  ctx: Omit<ValuationContext, 'memberId'>,
): MemberWealth[] {
  const family = calculateNetWorth(assets, liabilities, ctx);
  const familyNet = dec(family.netWorth.amount);

  return members.map((member) => {
    const memberCtx = { ...ctx, memberId: member.id };
    const summary = calculateNetWorth(assets, liabilities, memberCtx);
    const investmentValue = sumInScope(
      assets.filter(isInvestment),
      (a) => a.currentValue,
      memberCtx,
    );
    return {
      memberId: member.id,
      displayName: member.displayName,
      ...summary,
      investmentValue,
      shareOfFamilyPercent: familyNet.gt(0)
        ? toDecimalString(dec(summary.netWorth.amount).dividedBy(familyNet).times(new D(100)))
        : null,
    };
  });
}
