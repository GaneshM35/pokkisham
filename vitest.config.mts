import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/web/src/**/*.test.ts',
      'apps/mobile/src/**/*.test.ts',
      'backend/database/tests/**/*.test.ts',
      'scripts/**/*.test.ts',
      'backend/supabase/functions/**/*.test.ts',
    ],
    environment: 'node',
    testTimeout: 30_000,
  },
});
