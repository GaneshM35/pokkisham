import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';
import { hostedTestTarget, loadTargets } from './scripts/supabase-targets.mjs';

// Uses the same public URL and publishable key as the web app. No secret key.
const envFile = 'apps/web/.env.local';
const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';

// Refuses to start unless both the SQL setup and the app URL are the development project.
const projectRef =
  process.env.POKKISHAM_HOSTED_E2E === '1' ? hostedTestTarget(loadTargets(), url) : '';

export default defineConfig({
  test: {
    include: ['backend/database/hosted/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
    env: {
      HOSTED_SUPABASE_URL: url,
      HOSTED_SUPABASE_PUBLISHABLE_KEY: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
      HOSTED_PROJECT_REF: projectRef,
    },
  },
});
