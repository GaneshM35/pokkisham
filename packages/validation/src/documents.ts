import { z } from 'zod';
import { isValidISODate } from '@pokkisham/business-logic';
import { PRIVACY_LEVELS } from '@pokkisham/shared-types';
import { privacyLevelSchema, uuidSchema } from './primitives';

export const DOCUMENT_CATEGORIES = [
  'identity',
  'insurance',
  'property',
  'investment',
  'banking',
  'tax',
  'medical',
  'legal',
  'other',
] as const;

export const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;

export const documentCategorySchema = z.enum(DOCUMENT_CATEGORIES);

const optionalDate = z
  .string()
  .trim()
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional()
  .transform((value) => value ?? null)
  .refine((value) => value === null || isValidISODate(value), {
    message: 'Use a valid YYYY-MM-DD date',
  });

const optionalDescription = z
  .string()
  .max(2000, 'Description can be up to 2000 characters')
  .transform((value) => {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export function parseDocumentTags(value: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(value) ? value : (value ?? '').split(',');
  return raw.map((tag) => tag.trim()).filter(Boolean);
}

export const documentTagsSchema = z
  .array(z.string().trim().min(1, 'Each tag needs 1 to 32 characters').max(32))
  .max(12, 'Use at most 12 tags')
  .superRefine((tags, ctx) => {
    const seen = new Set<string>();
    for (const tag of tags) {
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', message: 'Tags must be unique' });
        return;
      }
      seen.add(key);
    }
  });

const documentDates = {
  expiresOn: optionalDate,
  renewalOn: optionalDate,
};

function datesInOrder(value: { expiresOn: string | null; renewalOn: string | null }) {
  return !value.expiresOn || !value.renewalOn || value.renewalOn <= value.expiresOn;
}

export const createDocumentSchema = z
  .object({
    familyId: uuidSchema,
    title: z.string().trim().min(1, 'Give the document a title').max(120),
    category: documentCategorySchema,
    privacy: privacyLevelSchema.default('private'),
    ownerMemberIds: z.array(uuidSchema).min(1, 'Choose at least one owner').max(20),
    description: optionalDescription,
    tags: documentTagsSchema.default([]),
    ...documentDates,
  })
  .refine(datesInOrder, {
    message: 'Renewal must be on or before the expiry date',
    path: ['renewalOn'],
  });

export const updateDocumentSchema = z.object({
  documentId: uuidSchema,
  title: z.string().trim().min(1, 'Give the document a title').max(120),
  category: documentCategorySchema,
});

export const updateDocumentMetadataSchema = z
  .object({
    documentId: uuidSchema,
    description: optionalDescription,
    tags: documentTagsSchema.default([]),
    ...documentDates,
  })
  .refine(datesInOrder, {
    message: 'Renewal must be on or before the expiry date',
    path: ['renewalOn'],
  });

export const documentPrivacySchema = z.object({
  documentId: uuidSchema,
  privacy: z.enum(PRIVACY_LEVELS),
});

export const documentOwnersSchema = z.object({
  documentId: uuidSchema,
  ownerMemberIds: z.array(uuidSchema).min(1, 'Choose at least one owner').max(20),
});

export const documentManagerSchema = z.object({
  documentId: uuidSchema,
  memberId: uuidSchema,
});

export const documentGrantSchema = z.object({
  documentId: uuidSchema,
  granteeMemberId: uuidSchema,
  accessLevel: z.enum(['view', 'edit']).default('view'),
});

export const documentIdSchema = z.object({ documentId: uuidSchema });
export const grantIdSchema = z.object({ grantId: uuidSchema });
export const versionIdSchema = z.object({
  documentId: uuidSchema,
  versionId: uuidSchema,
});
