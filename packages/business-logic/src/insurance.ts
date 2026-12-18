import {
  POLICY_TYPE_LABELS,
  type CurrencyCode,
  type FxRateTable,
  type ISODate,
  type InsurancePolicySummary,
  type Money,
  type PolicyType,
  type PremiumFrequency,
  type UUID,
} from '@pokkisham/shared-types';
import { D } from './decimal';
import { convertMoney, multiplyMoney, sumMoney } from './money';
import { daysBetween } from './dates';

const PAYMENTS_PER_YEAR: Record<PremiumFrequency, number> = {
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  yearly: 1,
  single: 0,
};

/** Recurring premium per year. Single-premium policies contribute nothing recurring. */
export function annualisedPremium(policy: InsurancePolicySummary): Money {
  return multiplyMoney(policy.premium, new D(PAYMENTS_PER_YEAR[policy.premiumFrequency]));
}

export interface CoverageByType {
  policyType: PolicyType;
  label: string;
  policyCount: number;
  sumAssured: Money;
  annualPremium: Money;
}

export interface CoverageSummary {
  byType: CoverageByType[];
  policyCount: number;
  totalAnnualPremium: Money;
  nextRenewal: { policyId: UUID; date: ISODate; daysUntil: number } | null;
}

/**
 * Protection summary. Sum assured is reported per policy type only — it is
 * not wealth and is deliberately kept out of every net worth calculation.
 */
export function summarizeCoverage(
  policies: readonly InsurancePolicySummary[],
  { baseCurrency, fx, today }: { baseCurrency: CurrencyCode; fx: FxRateTable; today: ISODate },
): CoverageSummary {
  const toBase = (m: Money) => convertMoney(m, baseCurrency, fx);
  const groups = new Map<PolicyType, InsurancePolicySummary[]>();
  for (const policy of policies) {
    groups.set(policy.policyType, [...(groups.get(policy.policyType) ?? []), policy]);
  }

  const byType: CoverageByType[] = [...groups].map(([policyType, group]) => ({
    policyType,
    label: POLICY_TYPE_LABELS[policyType],
    policyCount: group.length,
    sumAssured: sumMoney(
      group.map((p) => toBase(p.sumAssured)),
      baseCurrency,
    ),
    annualPremium: sumMoney(
      group.map((p) => toBase(annualisedPremium(p))),
      baseCurrency,
    ),
  }));

  const renewals = policies
    .filter((p): p is InsurancePolicySummary & { renewalDate: ISODate } => p.renewalDate !== null)
    .map((p) => ({
      policyId: p.id,
      date: p.renewalDate,
      daysUntil: daysBetween(today, p.renewalDate),
    }))
    .filter((r) => r.daysUntil >= 0)
    .sort((a, b) => a.daysUntil - b.daysUntil);

  return {
    byType,
    policyCount: policies.length,
    totalAnnualPremium: sumMoney(
      byType.map((t) => t.annualPremium),
      baseCurrency,
    ),
    nextRenewal: renewals[0] ?? null,
  };
}
