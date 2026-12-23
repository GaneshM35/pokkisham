// Synthetic Tokyo development only. Never emit event data, SQL or CLI diagnostics.
import { readFileSync } from 'node:fs';
import { runRemoteSql } from '../backend/database/hosted/remote-sql.ts';
import { loadTargets, resolveTarget } from './supabase-targets.mjs';
const [flag, target, mode, ...extra] = process.argv.slice(2);
if (
  flag !== '--target' ||
  target !== 'development' ||
  (mode !== undefined && mode !== '--claims' && mode !== '--permissions') ||
  extra.length
)
  throw new Error('Expected --target development');
const ref = resolveTarget(loadTargets(), target);
if (ref !== 'twtznzcaqaihjwlwyhqn') throw new Error('Unexpected development target');
process.env.HOSTED_PROJECT_REF = ref;
const sql = readFileSync(
  new URL(
    mode === '--permissions'
      ? '../backend/database/hosted/permission-lifecycle.sql'
      : mode === '--claims'
        ? '../backend/database/hosted/execution-claims.sql'
        : '../backend/database/hosted/ledger-integrity.sql',
    import.meta.url,
  ),
  'utf8',
);
try {
  const [summary] = runRemoteSql('begin transaction read only;\n' + sql + '\nrollback;');
  if (!Number.isInteger(summary?.failures)) throw new Error();
  process.stdout.write(JSON.stringify(summary) + '\n');
  if (summary.failures !== 0) process.exitCode = 1;
} catch {
  console.error('Development ledger audit did not complete. Stop before migration.');
  process.exitCode = 1;
}
