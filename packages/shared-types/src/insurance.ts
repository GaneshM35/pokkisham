import type { FamilyOwnedRecord } from './family';
import type { ISODate, Money, UUID } from './primitives';

export const POLICY_TYPES = [
  'term',
  'life',
  'health',
  'personal_accident',
  'vehicle',
  'home',
  'travel',
  'other',
] as const;

export type PolicyType = (typeof POLICY_TYPES)[number];

export const POLICY_TYPE_LABELS: Record<PolicyType, string> = {
  term: 'Term Insurance',
  life: 'Life Insurance',
  health: 'Health Insurance',
  personal_accident: 'Personal Accident',
  vehicle: 'Vehicle Insurance',
  home: 'Home / Property',
  travel: 'Travel Insurance',
  other: 'Other Policies',
};

export const PREMIUM_FREQUENCIES = [
  'monthly',
  'quarterly',
  'half_yearly',
  'yearly',
  'single',
] as const;
export type PremiumFrequency = (typeof PREMIUM_FREQUENCIES)[number];

/**
 * Insurance is protection, not wealth. `sumAssured` must never be added to
 * net worth; policies are intentionally not an `AssetHolding`.
 */
export interface InsurancePolicySummary extends FamilyOwnedRecord {
  policyType: PolicyType;
  insurer: string;
  planName: string;
  policyholderMemberId: UUID;
  insuredMemberIds: UUID[];
  sumAssured: Money;
  premium: Money;
  premiumFrequency: PremiumFrequency;
  renewalDate: ISODate | null;
}
