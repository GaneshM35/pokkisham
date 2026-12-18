import { z } from 'zod';
import { isDecimalString, isValidISODate, validateOwnership } from '@pokkisham/business-logic';
import { PRIVACY_LEVELS, SUPPORTED_CURRENCIES } from '@pokkisham/shared-types';

export const uuidSchema = z.uuid();

export const decimalStringSchema = z
  .string()
  .trim()
  .refine(isDecimalString, { message: 'Enter a plain decimal number, e.g. 1250.50' });

export const nonNegativeDecimalSchema = decimalStringSchema.refine((v) => !v.startsWith('-'), {
  message: 'Amount cannot be negative',
});

export const currencySchema = z.enum(SUPPORTED_CURRENCIES);

export const moneySchema = z.object({
  amount: decimalStringSchema,
  currency: currencySchema,
});

export const nonNegativeMoneySchema = z.object({
  amount: nonNegativeDecimalSchema,
  currency: currencySchema,
});

export const isoDateSchema = z
  .string()
  .refine(isValidISODate, { message: 'Use a valid YYYY-MM-DD date' });

export const privacyLevelSchema = z.enum(PRIVACY_LEVELS);

const OWNERSHIP_MESSAGES: Record<ReturnType<typeof validateOwnership>[number], string> = {
  no_owners: 'At least one legal owner is required',
  duplicate_owner: 'Each owner can appear only once',
  share_out_of_range: 'Each ownership share must be greater than 0 and at most 100',
  shares_do_not_total_100: 'Ownership shares must add up to exactly 100%',
};

export const ownershipListSchema = z
  .array(z.object({ memberId: z.string().min(1), sharePercent: decimalStringSchema }))
  .superRefine((owners, ctx) => {
    if (!owners.every((o) => isDecimalString(o.sharePercent))) return;
    for (const issue of validateOwnership(owners)) {
      ctx.addIssue({ code: 'custom', message: OWNERSHIP_MESSAGES[issue] });
    }
  });
