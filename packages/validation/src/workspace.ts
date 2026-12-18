import { z } from 'zod';
import { PERMISSIONS, SUPPORTED_CURRENCIES } from '@pokkisham/shared-types';

/**
 * Form schemas for authentication and family workspaces. These give fast,
 * friendly feedback; the database re-checks every rule and is the authority.
 */

export const PASSWORD_MIN_LENGTH = 10;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email address is too long')
  .pipe(z.email('Enter a valid email address'));

/** Mirrors backend/supabase/config.jsonc: 10+ characters with letters and digits. */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(72, 'Use at most 72 characters')
  .refine((v) => /[a-z]/i.test(v) && /\d/.test(v), 'Include at least one letter and one number');

const nameSchema = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const displayNameSchema = nameSchema('Name', 80);
export const relationshipSchema = optionalText(40);

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});

export const signUpSchema = z.object({
  displayName: displayNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
});

export const passwordResetRequestSchema = z.object({ email: emailSchema });

export const newPasswordFormSchema = z
  .object({ password: newPasswordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const profileSchema = z.object({ displayName: displayNameSchema });

export const createFamilySchema = z.object({
  familyName: nameSchema('Family name', 80),
  displayName: displayNameSchema,
  relationship: relationshipSchema,
});

export const familySettingsSchema = z.object({
  familyId: z.uuid(),
  familyName: nameSchema('Family name', 80),
  baseCurrency: z.enum(SUPPORTED_CURRENCIES),
});

export const addPersonSchema = z.object({
  familyId: z.uuid(),
  displayName: displayNameSchema,
  relationship: relationshipSchema,
});

export const invitationSchema = z
  .object({
    familyId: z.uuid(),
    email: emailSchema,
    roleId: z.uuid('Choose a role'),
    memberId: z
      .union([z.uuid(), z.literal('')])
      .optional()
      .transform((v) => (v ? v : null)),
    displayName: optionalText(80),
    relationship: relationshipSchema,
  })
  .refine((v) => v.memberId !== null || v.displayName !== null, {
    message: 'Enter a name, or choose an existing person',
    path: ['displayName'],
  });

/** 64 lowercase hex characters, as issued by create_invitation. */
export const invitationTokenSchema = z.string().regex(/^[0-9a-f]{64}$/, 'Invalid invitation link');

export const customRoleSchema = z.object({
  familyId: z.uuid(),
  name: nameSchema('Role name', 60),
  description: optionalText(200),
  permissions: z.array(z.enum(PERMISSIONS)).min(1, 'Choose at least one permission'),
});

/**
 * Only same-site relative paths are allowed after sign-in; anything else
 * (absolute URLs, protocol-relative `//host`, backslashes) falls back to `/`.
 */
export function safeRedirectPath(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  if ([...value].some((c) => c.charCodeAt(0) < 0x20)) return fallback;
  return value;
}
