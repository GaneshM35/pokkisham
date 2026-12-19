import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../../..');
const SCANNED = ['apps/web/src', 'apps/mobile/src', 'apps/mobile/App.tsx', 'packages'];
const FORBIDDEN = [/SUPABASE_SECRET_KEY/, /service_role/i, /sb_secret_/, /SERVICE_ROLE_KEY/];
const ENV_EXAMPLES = ['.env.example', 'apps/web/.env.example', 'apps/mobile/.env.example'];
/** Public variables are compiled into bundles; their names must never suggest a secret. */
const SECRET_LOOKING_PUBLIC =
  /\b(?:NEXT_PUBLIC|EXPO_PUBLIC)_\w*(?:SECRET|SERVICE|PRIVATE|PASSWORD|TOKEN|DB_URL)\w*/g;

function sourceFiles(path: string): string[] {
  const full = join(ROOT, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) return [];
    const child = join(path, entry.name);
    if (entry.isDirectory()) return sourceFiles(child);
    return /\.(ts|tsx|js|mjs)$/.test(entry.name) && !entry.name.endsWith('.test.ts')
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

  it('never gives a secret-looking name a public (bundled) prefix', () => {
    const files = [...SCANNED.flatMap(sourceFiles), ...ENV_EXAMPLES.map((f) => join(ROOT, f))];
    const offenders = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(SECRET_LOOKING_PUBLIC)].map(
        (m) => `${relative(ROOT, file)}: ${m[0]}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});

describe('env example files', () => {
  it('contain variable names only, never values', () => {
    const withValues = ENV_EXAMPLES.flatMap((file) =>
      readFileSync(join(ROOT, file), 'utf8')
        .split('\n')
        .filter((line) => /^\s*[A-Z][A-Z0-9_]*\s*=\s*\S/.test(line))
        .map((line) => `${file}: ${line.split('=')[0]}`),
    );
    expect(withValues).toEqual([]);
  });
});
