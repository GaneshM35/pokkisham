import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../../..');
const SCANNED = ['apps/web/src', 'apps/mobile/src', 'apps/mobile/App.tsx', 'packages'];
const FORBIDDEN = [/SUPABASE_SECRET_KEY/, /service_role/i, /sb_secret_/, /SERVICE_ROLE_KEY/];

function sourceFiles(path: string): string[] {
  const full = join(ROOT, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) return [];
    const child = join(path, entry.name);
    if (entry.isDirectory()) return sourceFiles(child);
    return /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')
      ? [join(ROOT, child)]
      : [];
  });
}

describe('client code', () => {
  it('never references the Supabase secret / service-role key', () => {
    const offenders = SCANNED.flatMap(sourceFiles).filter((file) => {
      const text = readFileSync(file, 'utf8');
      return FORBIDDEN.some((pattern) => pattern.test(text));
    });
    expect(offenders.map((f) => relative(ROOT, f))).toEqual([]);
  });
});
