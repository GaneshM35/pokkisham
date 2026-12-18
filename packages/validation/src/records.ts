import { z } from 'zod';
import {
  ASSET_CLASSES,
  LIABILITY_KINDS,
  POLICY_TYPES,
  PREMIUM_FREQUENCIES,
} from '@pokkisham/shared-types';
import {
  isoDateSchema,
  nonNegativeMoneySchema,
  ownershipListSchema,
  privacyLevelSchema,
} from './primitives';

const familyOwnedRecordSchema = z.object({
  id: z.string().min(1),
  familyId: z.string().min(1),
  owners: ownershipListSchema,
  managedByMemberId: z.string().min(1),
  privacy: privacyLevelSchema,
});

export const assetHoldingSchema = familyOwnedRecordSchema.extend({
  name: z.string().trim().min(1).max(120),
  assetClass: z.enum(ASSET_CLASSES),
  investedAmount: nonNegativeMoneySchema,
  currentValue: nonNegativeMoneySchema,
  valuationDate: isoDateSchema,
});

export const liabilitySchema = familyOwnedRecordSchema.extend({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(LIABILITY_KINDS),
  outstanding: nonNegativeMoneySchema,
  asOf: isoDateSchema,
});

export const insurancePolicySummarySchema = familyOwnedRecordSchema.extend({
  policyType: z.enum(POLICY_TYPES),
  insurer: z.string().trim().min(1).max(120),
  planName: z.string().trim().min(1).max(120),
  policyholderMemberId: z.string().min(1),
  insuredMemberIds: z.array(z.string().min(1)).min(1),
  sumAssured: nonNegativeMoneySchema,
  premium: nonNegativeMoneySchema,
  premiumFrequency: z.enum(PREMIUM_FREQUENCIES),
  renewalDate: isoDateSchema.nullable(),
});
