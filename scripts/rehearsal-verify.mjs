#!/usr/bin/env node
/**
 * Verifies a local rehearsal restore. Prints counts and pass/fail only.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { DOCUMENT_BUCKET } from './backup/constants.mjs';
import { BackupError } from './backup/errors.mjs';
import { info } from './backup/log.mjs';
import { localCredentials } from './restore-local.mjs';

function dbContainer() {
  const result = spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' });
  const names = (result.stdout ?? '').split('\n').map((name) => name.trim());
  const match = names.find((name) => name === 'supabase_db_backend' || /supabase_db_/.test(name));
  if (!match) throw new BackupError('Local Supabase database container is not running.');
  return match;
}

function query(sql) {
  const result = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      dbContainer(),
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-t',
      '-A',
      '-c',
      sql,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new BackupError('Local verification query failed.');
  return (result.stdout ?? '').trim();
}

function queryJson(sql) {
  const text = query(sql);
  return text ? JSON.parse(text) : null;
}

export async function verifyLocalRestore(expected) {
  const counts = queryJson(`
    select json_build_object(
      'authUsers', (select count(*) from auth.users),
      'mfaFactors', (select count(*) from auth.mfa_factors),
      'families', (select count(*) from public.families),
      'members', (select count(*) from public.family_members),
      'documents', (select count(*) from public.documents),
      'documentVersions', (select count(*) from public.document_versions),
      'storageObjects', (select count(*) from storage.objects where bucket_id = '${DOCUMENT_BUCKET}'),
      'bucketPublic', (select public from storage.buckets where id = '${DOCUMENT_BUCKET}'),
      'migrations', (select count(*) from supabase_migrations.schema_migrations),
      'rlsDisabled', (
        select count(*) from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
      ),
      'authTrigger', exists (
        select 1 from pg_trigger where tgname = 'on_auth_user_created' and not tgisinternal
      ),
      'passwordHashes', (
        select count(*) from auth.users where encrypted_password is not null and encrypted_password <> ''
      )
    );
  `);

  const failures = [];
  if (expected?.counts) {
    if (counts.authUsers !== expected.counts.authUsers) failures.push('auth user count');
    if (counts.mfaFactors !== expected.counts.mfaFactors) failures.push('mfa factor count');
    if (counts.documents !== expected.counts.documents) failures.push('document count');
    if (counts.documentVersions !== expected.counts.documentVersions) {
      failures.push('document version count');
    }
    if (counts.storageObjects !== expected.counts.storageObjects)
      failures.push('storage object count');
  }
  if (counts.bucketPublic !== false) failures.push('bucket privacy');
  if (counts.rlsDisabled !== 0) failures.push('rls');
  if (counts.authTrigger !== true) failures.push('auth trigger');
  if (counts.authUsers > 0 && counts.passwordHashes !== counts.authUsers) {
    failures.push('password hashes');
  }

  const local = localCredentials();
  const { createClient } = await import('@supabase/supabase-js');
  const admin = createClient(local.url, local.serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const anon = createClient(local.url, local.anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let checksumMatches = 0;
  const objects = expected?.objects ?? [];
  for (const object of objects) {
    const downloaded = await admin.storage.from(DOCUMENT_BUCKET).download(object.path);
    if (downloaded.error || !downloaded.data) {
      failures.push('missing restored object');
      break;
    }
    const bytes = Buffer.from(await downloaded.data.arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== object.size || sha256 !== object.sha256) {
      failures.push('object checksum');
      break;
    }
    checksumMatches += 1;
  }

  if (objects[0]) {
    const leaked = await anon.storage.from(DOCUMENT_BUCKET).download(objects[0].path);
    if (!leaked.error) failures.push('anonymous storage download');
  }

  const result = {
    counts,
    checksumMatches,
    failures,
    ok: failures.length === 0,
  };
  info(
    `Local verify: users=${counts.authUsers} mfa=${counts.mfaFactors} documents=${counts.documents} objects=${counts.storageObjects} checksums=${checksumMatches} failures=${failures.length}`,
  );
  if (!result.ok) throw new BackupError(`Local verification failed: ${failures.join(', ')}`);
  return result;
}

async function main() {
  await verifyLocalRestore();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`\n  ${error instanceof BackupError ? error.message : error.message}\n`);
    process.exit(1);
  });
}
