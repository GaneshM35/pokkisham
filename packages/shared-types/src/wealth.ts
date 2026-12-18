import type { FamilyOwnedRecord } from './family';
import type { ISODate, Money } from './primitives';

export const ASSET_CLASSES = [
  'indian_equity',
  'mutual_fund',
  'us_equity',
  'ppf',
  'nps',
  'digital_gold',
  'physical_gold',
  'fixed_deposit',
  'bond',
  'cash',
  'real_estate',
  'other',
] as const;

export type AssetClass = (typeof ASSET_CLASSES)[number];

export interface AssetClassMeta {
  label: string;
  /** Investments count towards portfolio value and returns. All assets count towards net worth. */
  isInvestment: boolean;
}

export const ASSET_CLASS_META: Record<AssetClass, AssetClassMeta> = {
  indian_equity: { label: 'Indian Stocks & ETFs', isInvestment: true },
  mutual_fund: { label: 'Mutual Funds', isInvestment: true },
  us_equity: { label: 'US Stocks & ETFs', isInvestment: true },
  ppf: { label: 'PPF', isInvestment: true },
  nps: { label: 'NPS', isInvestment: true },
  digital_gold: { label: 'Digital Gold', isInvestment: true },
  physical_gold: { label: 'Physical Gold', isInvestment: true },
  fixed_deposit: { label: 'Fixed Deposits', isInvestment: true },
  bond: { label: 'Bonds', isInvestment: true },
  cash: { label: 'Cash & Savings', isInvestment: false },
  real_estate: { label: 'Real Estate', isInvestment: false },
  other: { label: 'Other Assets', isInvestment: false },
};

/**
 * Point-in-time view of an asset used by dashboards. The authoritative
 * history lives in transactions and valuations (Milestones 3–4).
 */
export interface AssetHolding extends FamilyOwnedRecord {
  name: string;
  assetClass: AssetClass;
  /** Net cost of the current holding, in the asset's own currency. */
  investedAmount: Money;
  /** Latest valuation, in the asset's own currency. */
  currentValue: Money;
  valuationDate: ISODate;
}

export const LIABILITY_KINDS = [
  'home_loan',
  'vehicle_loan',
  'personal_loan',
  'education_loan',
  'credit_card',
  'other',
] as const;

export type LiabilityKind = (typeof LIABILITY_KINDS)[number];

export const LIABILITY_KIND_LABELS: Record<LiabilityKind, string> = {
  home_loan: 'Home Loan',
  vehicle_loan: 'Vehicle Loan',
  personal_loan: 'Personal Loan',
  education_loan: 'Education Loan',
  credit_card: 'Credit Card',
  other: 'Other Liability',
};

export interface Liability extends FamilyOwnedRecord {
  name: string;
  kind: LiabilityKind;
  outstanding: Money;
  asOf: ISODate;
}
