import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { repoRoot } from '../supabase-targets.mjs';
import { DOCUMENT_BUCKET } from './constants.mjs';
import { BackupError } from './errors.mjs';
import { removePlaintext, trackPlaintext, untrackPlaintext } from './cleanup.mjs';
import { sanitize } from './log.mjs';
import { assertNotBlockedRef } from './target.mjs';

function runSupabase(args) {
  const result = spawnSync('npx', ['supabase', ...args, '--workdir', 'backend'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' },
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    throw new BackupError(`Supabase command failed: ${sanitize(result.stderr || result.stdout)}`);
  }
  return result.stdout ?? '';
}

function dump(ref, file, extra) {
  assertNotBlockedRef(ref);
  runSupabase(['db', 'dump', `--remote=${ref}`, '-f', file, ...extra]);
  if (!existsSync(file) || statSync(file).size === 0) {
    throw new BackupError('A database dump file was not created.');
  }
  chmodSync(file, 0o600);
}

export function dumpDatabase(ref, workDir) {
  dump(ref, path.join(workDir, 'roles.sql'), ['--role-only']);
  dump(ref, path.join(workDir, 'schema.sql'), []);
  dump(ref, path.join(workDir, 'app-data.sql'), [
    '--data-only',
    '--use-copy',
    '--schema',
    'public,private',
  ]);
  dump(ref, path.join(workDir, 'history-schema.sql'), ['--schema', 'supabase_migrations']);
  dump(ref, path.join(workDir, 'history-data.sql'), [
    '--data-only',
    '--use-copy',
    '--schema',
    'supabase_migrations',
  ]);
}

export function dumpAuth(ref, workDir) {
  dump(ref, path.join(workDir, 'auth-data.sql'), ['--data-only', '--use-copy', '--schema', 'auth']);
}

export function dumpStorageMetadata(ref, workDir) {
  dump(ref, path.join(workDir, 'storage-metadata.sql'), [
    '--data-only',
    '--use-copy',
    '--schema',
    'storage',
    '--exclude',
    'storage.buckets_vectors',
    '--exclude',
    'storage.vector_indexes',
  ]);
}

export function queryJson(ref, sql) {
  assertNotBlockedRef(ref);
  const dir = mkdtempSync(path.join(tmpdir(), 'pokkisham-backup-sql-'));
  trackPlaintext(dir);
  const file = path.join(dir, 'query.sql');
  writeFileSync(file, sql, { mode: 0o600 });
  try {
    const stdout = runSupabase([
      'db',
      'query',
      `--remote=${ref}`,
      '--yes',
      '--output-format',
      'json',
      '--agent',
      'no',
      '--file',
      file,
    ]);
    const start = stdout.search(/[[{]/);
    if (start === -1) return [];
    const parsed = JSON.parse(stdout.slice(start));
    return Array.isArray(parsed) ? parsed : (parsed.rows ?? []);
  } finally {
    removePlaintext(dir);
    untrackPlaintext(dir);
  }
}

export function readInventory(ref) {
  const rows = queryJson(
    ref,
    `select json_build_object(
      'authUsers', (select count(*) from auth.users),
      'mfaFactors', (select count(*) from auth.mfa_factors),
      'documents', (select count(*) from public.documents),
      'documentVersions', (select count(*) from public.document_versions),
      'bucketPublic', (select public from storage.buckets where id = '${DOCUMENT_BUCKET}'),
      'triggerPresent', exists (
        select 1 from pg_trigger
        where tgname = 'on_auth_user_created' and not tgisinternal
      ),
      'migrations', (
        select coalesce(json_agg(version order by version), '[]'::json)
        from supabase_migrations.schema_migrations
      ),
      'objects', (
        select coalesce(json_agg(json_build_object(
          'path', name,
          'size', coalesce((metadata->>'size')::bigint, 0),
          'mime', metadata->>'mimetype'
        ) order by name), '[]'::json)
        from storage.objects
        where bucket_id = '${DOCUMENT_BUCKET}'
      ),
      'versions', (
        select coalesce(json_agg(json_build_object(
          'path', object_path,
          'status', status,
          'size', size_bytes,
          'sha256', sha256,
          'mime', mime_type
        ) order by object_path), '[]'::json)
        from public.document_versions
      )
    ) as inventory;`,
  );
  const inventory = rows[0]?.inventory ?? rows[0];
  if (!inventory || typeof inventory !== 'object') {
    throw new BackupError('Could not read the development inventory.');
  }
  return inventory;
}

export function readAuthCustomSql(ref) {
  const rows = queryJson(
    ref,
    `select pg_get_triggerdef(t.oid) as definition
     from pg_trigger t
     where t.tgname = 'on_auth_user_created' and not t.tgisinternal;`,
  );
  const definition = rows[0]?.definition;
  if (!definition) {
    throw new BackupError('Custom Auth trigger on_auth_user_created is missing.');
  }
  return [
    '-- Custom Auth objects excluded from the default schema dump.',
    'drop trigger if exists on_auth_user_created on auth.users;',
    `${definition};`,
    '',
  ].join('\n');
}

function walkFiles(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walkFiles(full, rel));
    else if (entry.isFile()) found.push(rel);
  }
  return found;
}

export function copyStorageObjects(ref, workDir) {
  assertNotBlockedRef(ref);
  const dest = path.join(workDir, 'storage-download');
  runSupabase([
    'storage',
    'cp',
    '--experimental',
    '--recursive',
    `--remote=${ref}`,
    `ss:///${DOCUMENT_BUCKET}`,
    dest,
  ]);
  return dest;
}

export function listDownloadedObjects(downloadDir) {
  const files = walkFiles(downloadDir);
  return files.map((rel) => {
    const normalized = rel.replace(/^documents\//, '');
    return { path: normalized, file: path.join(downloadDir, rel) };
  });
}

export function listRemoteStoragePaths(ref) {
  assertNotBlockedRef(ref);
  const stdout = runSupabase([
    'storage',
    'ls',
    '--experimental',
    '--recursive',
    `--remote=${ref}`,
    `ss:///${DOCUMENT_BUCKET}`,
  ]);
  const start = stdout.search(/[[{]/);
  if (start === -1) return [];
  const parsed = JSON.parse(stdout.slice(start));
  const paths = parsed.paths ?? [];
  return paths.map((value) => String(value).replace(new RegExp(`^/?${DOCUMENT_BUCKET}/`), ''));
}
