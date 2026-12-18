import type { ActivityItem, Reminder } from './activity';
import type { FamilyMember } from './family';
import type { InsurancePolicySummary } from './insurance';
import type { CurrencyCode, FxRateTable, UUID } from './primitives';
import type { AssetHolding, Liability } from './wealth';

/**
 * Everything a viewer is permitted to see in one family workspace. In
 * production this is assembled from RLS-filtered queries, so a snapshot never
 * contains records the viewer cannot access.
 */
export interface FamilySnapshot {
  family: { id: UUID; name: string };
  baseCurrency: CurrencyCode;
  fx: FxRateTable;
  members: FamilyMember[];
  assets: AssetHolding[];
  liabilities: Liability[];
  policies: InsurancePolicySummary[];
  reminders: Reminder[];
  activity: ActivityItem[];
}
