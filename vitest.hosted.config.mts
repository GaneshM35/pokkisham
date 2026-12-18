import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

// Uses the same public URL and publishable key as the web app. No secret key.
const envFile = 'apps/web/.env.local';
const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};

export default defineConfig({
  test: {
    include: ['backend/database/hosted/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
    env: {
      HOSTED_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL ?? '',
      HOSTED_SUPABASE_PUBLISHABLE_KEY: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
    },
  },
});
