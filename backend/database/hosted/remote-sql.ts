/**
 * Runs SQL against the development project through the Supabase CLI
 * (`supabase db query --remote=<ref>`), which authenticates with the
 * developer's CLI login. No database password or secret API key is involved.
 * The ref comes from vitest.hosted.config.mts, which has already checked it is
 * the development target; the CLI's linked project is never used.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const repoRoot = path.resolve(import.meta.dirname, '../../..');

export function runRemoteSql<T = Record<string, unknown>>(sql: string): T[] {
  return runRemoteSqlOnce(sql, 0);
}

function runRemoteSqlOnce<T = Record<string, unknown>>(sql: string, attempt: number): T[] {
  const projectRef = process.env.HOSTED_PROJECT_REF ?? '';
  if (!/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error(
      'No verified development project ref. Run hosted tests with npm run test:hosted.',
    );
  }
  // Test passwords appear in setup SQL, so it goes through a private temp file
  // instead of the process list.
  const dir = mkdtempSync(path.join(tmpdir(), 'pokkisham-e2e-'));
  const file = path.join(dir, 'query.sql');
  writeFileSync(file, sql, { mode: 0o600 });
  try {
    const result = spawnSync(
      'npx',
      [
        'supabase',
        'db',
        'query',
        '--workdir',
        'backend',
        `--remote=${projectRef}`,
        '--yes',
        '--output-format',
        'json',
        // Agent mode wraps rows in an envelope; keep the output identical everywhere.
        '--agent',
        'no',
        '--file',
        file,
      ],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' },
      },
    );
    const stdout = result.stdout ?? '';
    if (result.status !== 0) {
      const detail = `${result.stderr}\n${stdout}`;
      // The management API sometimes drops one request. A retry is safe only
      // when the script rolls itself back, which the sample-record check does.
      if (attempt === 0 && /Transport error/.test(detail) && /^\s*begin;/i.test(sql)) {
        return runRemoteSqlOnce(sql, 1);
      }
      throw new Error(`Remote SQL failed:\n${detail}`.trim());
    }
    const start = stdout.search(/[[{]/);
    if (start === -1) return [];
    const parsed = JSON.parse(stdout.slice(start)) as T[] | { rows?: T[] };
    return Array.isArray(parsed) ? parsed : (parsed.rows ?? []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function sqlUuid(value: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) {
    throw new Error(`Not a UUID: ${value}`);
  }
  return `'${value}'`;
}
