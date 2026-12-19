import { z } from 'zod';

/**
 * Public Supabase configuration. These values are embedded in client bundles
 * by design; data protection comes from RLS, not from hiding them.
 */
export const publicSupabaseConfigSchema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  publishableKey: z.string().trim().min(20),
});

export type PublicSupabaseConfig = z.infer<typeof publicSupabaseConfigSchema>;

export type SupabaseConfigResult =
  | { status: 'configured'; config: PublicSupabaseConfig }
  | { status: 'missing'; missing: Array<keyof PublicSupabaseConfig> }
  | { status: 'invalid'; invalid: Array<keyof PublicSupabaseConfig> };

/**
 * Interprets raw env values without throwing, so apps can render a clear
 * "not configured" state. Never echo the values themselves in UI or logs.
 */
export function readSupabaseConfig(raw: {
  url: string | undefined;
  publishableKey: string | undefined;
}): SupabaseConfigResult {
  const missing = (Object.keys(raw) as Array<keyof PublicSupabaseConfig>).filter(
    (key) => !raw[key]?.trim(),
  );
  if (missing.length > 0) return { status: 'missing', missing };

  const parsed = publicSupabaseConfigSchema.safeParse(raw);
  if (parsed.success) return { status: 'configured', config: parsed.data };

  const invalid = [
    ...new Set(parsed.error.issues.map((issue) => issue.path[0] as keyof PublicSupabaseConfig)),
  ];
  return { status: 'invalid', invalid };
}

export const APP_ENVIRONMENTS = ['development', 'preview', 'production'] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

/**
 * Which deployment this build belongs to. Anything other than an exact
 * "production" counts as non-production, so a missing or mistyped value
 * shows the synthetic-data warning instead of hiding it.
 */
export function readAppEnvironment(raw: string | undefined): AppEnvironment {
  const value = raw?.trim().toLowerCase();
  return value === 'production' || value === 'preview' ? value : 'development';
}

/** Warning shown on every non-production screen; null in production. */
export function environmentNotice(env: AppEnvironment): string | null {
  if (env === 'production') return null;
  const name = env === 'preview' ? 'Preview' : 'Development';
  return `${name} environment — use synthetic data only, never real family records.`;
}
