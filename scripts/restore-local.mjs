#!/usr/bin/env node
/**
 * Restores a rehearsal backup into the isolated local Supabase stack only.
 * Hosted development and production are refused.
 *
 *   node scripts/restore-local.mjs --archive <file.tar.age> --rehearsal-only
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractTar } from './backup/archive.mjs';
import {
  installPlaintextCleanupHandlers,
  removePlaintext,
  restrictPlaintextTree,
  sweepAbandonedPlaintext,
  trackPlaintext,
  untrackPlaintext,
} from './backup/cleanup.mjs';
import { DEFAULT_KEY_FILE, DEFAULT_REHEARSAL_DIR, DOCUMENT_BUCKET } from './backup/constants.mjs';
import { decryptFile } from './backup/crypto.mjs';
import { BackupError } from './backup/errors.mjs';
import { info, sanitize } from './backup/log.mjs';
import { verifyManifest } from './backup/verify.mjs';
import { repoRoot } from './supabase-targets.mjs';

const LOCAL_DB = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const BLOCKED_HOSTS = ['supabase.co', 'twtznzcaqaihjwlwyhqn', 'ccvjxewrqtdzeafyslqu'];

function parseArgs(argv) {
  let archive;
  let rehearsalOnly = false;
  let stopAfter = '';
  let skipData = false;
  let keyFile = process.env.POKKISHAM_BACKUP_KEY_FILE || DEFAULT_KEY_FILE;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--archive') archive = argv[++i];
    else if (arg.startsWith('--archive=')) archive = arg.slice('--archive='.length);
    else if (arg === '--rehearsal-only') rehearsalOnly = true;
    else if (arg === '--stop-after') stopAfter = argv[++i];
    else if (arg.startsWith('--stop-after=')) stopAfter = arg.slice('--stop-after='.length);
    else if (arg === '--skip-data') skipData = true;
    else if (arg === '--key-file') keyFile = argv[++i];
    else throw new BackupError(`Unknown argument "${arg}".`);
  }
  return { archive, rehearsalOnly, stopAfter, skipData, keyFile };
}

function assertLocalOnly(dbUrl) {
  if (dbUrl !== LOCAL_DB) {
    throw new BackupError('Restore refused: only the local database URL is allowed.');
  }
  for (const blocked of BLOCKED_HOSTS) {
    if (dbUrl.includes(blocked)) {
      throw new BackupError('Restore refused: hosted projects are not a restore target.');
    }
  }
}

function dbContainer() {
  const result = spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' });
  if (result.status !== 0) throw new BackupError('Docker is not available.');
  const names = (result.stdout ?? '').split('\n').map((name) => name.trim());
  const match = names.find((name) => name === 'supabase_db_backend' || /supabase_db_/.test(name));
  if (!match) throw new BackupError('Local Supabase database container is not running.');
  return match;
}

function psql(sql, { file = false } = {}) {
  const container = dbContainer();
  const args = [
    'exec',
    '-i',
    container,
    'psql',
    '-U',
    'postgres',
    '-d',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
  ];
  if (!file) args.push('-c', sql);
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    input: file ? sql : undefined,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new BackupError(`Local restore SQL failed: ${sanitize(result.stderr || result.stdout)}`);
  }
  return result.stdout ?? '';
}

function psqlFile(file) {
  psql(readFileSync(file, 'utf8'), { file: true });
}

function latestArchive() {
  const dir = path.join(DEFAULT_REHEARSAL_DIR, 'development');
  if (!existsSync(dir)) throw new BackupError('No rehearsal backup directory exists.');
  const archives = readdirSync(dir)
    .filter((name) => name.endsWith('.tar.age'))
    .sort();
  if (archives.length === 0) throw new BackupError('No rehearsal archive exists.');
  return path.join(dir, archives[archives.length - 1]);
}

function walk(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full, rel));
    else if (entry.isFile()) found.push({ path: rel, file: full });
  }
  return found;
}

async function uploadObjects(extracted, local, manifest) {
  const { createClient } = await import('@supabase/supabase-js');
  const client = createClient(local.url, local.serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const mimeByPath = new Map(
    (manifest.objects ?? []).map((object) => [object.path, object.mimeType]),
  );
  const objects = walk(path.join(extracted, 'storage', 'documents'));
  for (const object of objects) {
    const bytes = readFileSync(object.file);
    const uploaded = await client.storage.from(DOCUMENT_BUCKET).upload(object.path, bytes, {
      upsert: true,
      contentType: mimeByPath.get(object.path) || 'application/pdf',
    });
    if (uploaded.error) {
      throw new BackupError('Failed to restore a Storage object.');
    }
  }
  return objects.length;
}

function localCredentials() {
  const result = spawnSync('npx', ['supabase', 'status', '--workdir', 'backend', '-o', 'json'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' },
  });
  if (result.status !== 0) throw new BackupError('Could not read local Supabase status.');
  const start = (result.stdout ?? '').search(/[[{]/);
  const parsed = JSON.parse((result.stdout ?? '').slice(start));
  const url = parsed.API_URL || parsed.apiUrl || parsed.api_url;
  const serviceRole =
    parsed.SECRET_KEY ||
    parsed.SERVICE_ROLE_KEY ||
    parsed.serviceRoleKey ||
    parsed.service_role_key;
  const anon = parsed.PUBLISHABLE_KEY || parsed.ANON_KEY || parsed.anonKey || parsed.publishableKey;
  if (!url || !String(url).includes('127.0.0.1')) {
    throw new BackupError('Local API URL is missing or is not local.');
  }
  if (!serviceRole || !anon) throw new BackupError('Local API keys are missing.');
  return { url, serviceRole, anon };
}

export async function restoreLocal(options) {
  const started = Date.now();
  if (!options.rehearsalOnly) {
    throw new BackupError('Local restore requires explicit --rehearsal-only confirmation.');
  }
  assertLocalOnly(LOCAL_DB);
  const archive = options.archive || latestArchive();
  if (!existsSync(archive)) throw new BackupError('Rehearsal archive is missing.');
  if (!archive.includes('PokkishamRehearsal') && !archive.includes('rehearsal')) {
    throw new BackupError('Restore refused: archive is not a rehearsal backup.');
  }

  sweepAbandonedPlaintext();
  const temp = mkdtempSync(path.join(tmpdir(), 'pokkisham-restore-'));
  chmodSync(temp, 0o700);
  trackPlaintext(temp);
  const tarFile = path.join(temp, 'backup.tar');
  const extracted = path.join(temp, 'extracted');
  mkdirSync(extracted, { mode: 0o700 });
  try {
    decryptFile(archive, tarFile, options.keyFile);
    extractTar(tarFile, extracted);
    restrictPlaintextTree(extracted);
    const manifest = await verifyManifest(extracted);
    if (options.stopAfter === 'decrypt') {
      if (!options.keepTemp) {
        removePlaintext(temp);
        untrackPlaintext(temp);
        return { manifest, stopped: true, elapsedMs: Date.now() - started };
      }
      return { manifest, extracted, temp, stopped: true, elapsedMs: Date.now() - started };
    }

    info('Preparing the isolated local database.');
    psql(`
      drop schema if exists public cascade;
      drop schema if exists private cascade;
      drop schema if exists supabase_migrations cascade;
      create schema public;
      grant usage on schema public to postgres, anon, authenticated, service_role;
      truncate table auth.users cascade;
      set session_replication_role = replica;
      delete from storage.objects;
      delete from storage.buckets;
      set session_replication_role = origin;
    `);
    if (options.stopAfter === 'prepare') {
      throw new BackupError('Restoration interrupted after prepare.');
    }

    psql(`
      alter default privileges for role postgres in schema public
        revoke all on tables from anon, authenticated, service_role;
      alter default privileges for role postgres in schema public
        revoke all on sequences from anon, authenticated, service_role;
      alter default privileges for role postgres in schema public
        revoke all on functions from anon, authenticated, service_role;
    `);

    psqlFile(path.join(extracted, 'roles.sql'));
    psqlFile(path.join(extracted, 'schema.sql'));
    if (options.stopAfter === 'schema') {
      throw new BackupError('Restoration interrupted after schema.');
    }

    const dataSql = [
      'SET session_replication_role = replica;',
      options.skipData ? '' : readFileSync(path.join(extracted, 'auth-data.sql'), 'utf8'),
      options.skipData ? '' : readFileSync(path.join(extracted, 'storage-metadata.sql'), 'utf8'),
      options.skipData ? '' : readFileSync(path.join(extracted, 'app-data.sql'), 'utf8'),
      readFileSync(path.join(extracted, 'history-schema.sql'), 'utf8'),
      readFileSync(path.join(extracted, 'history-data.sql'), 'utf8'),
      readFileSync(path.join(extracted, 'auth-custom.sql'), 'utf8'),
      'SET session_replication_role = origin;',
    ].join('\n');
    if (options.stopAfter === 'auth' && !options.skipData) {
      psql(
        [
          'SET session_replication_role = replica;',
          readFileSync(path.join(extracted, 'auth-data.sql'), 'utf8'),
          'SET session_replication_role = origin;',
        ].join('\n'),
        { file: true },
      );
      throw new BackupError('Restoration interrupted after Auth data.');
    }
    psql(dataSql, { file: true });

    const local = localCredentials();
    const restoredObjects =
      options.skipStorage || options.skipData ? 0 : await uploadObjects(extracted, local, manifest);

    const elapsedMs = Date.now() - started;
    info(`Local restore finished in ${elapsedMs} ms. Objects uploaded: ${restoredObjects}.`);
    if (!options.keepTemp) {
      removePlaintext(temp);
      untrackPlaintext(temp);
      return { manifest, local, elapsedMs, restoredObjects };
    }
    return { manifest, extracted, temp, local, elapsedMs, restoredObjects };
  } catch (error) {
    try {
      removePlaintext(temp);
      untrackPlaintext(temp);
    } catch (cleanupError) {
      throw cleanupError instanceof BackupError
        ? cleanupError
        : new BackupError('Plaintext cleanup failed. Restore cannot be treated as complete.');
    }
    throw error instanceof BackupError ? error : new BackupError(error.message);
  }
}

export function cleanupRestorePlaintext(temp) {
  if (!temp) return;
  removePlaintext(temp);
  untrackPlaintext(temp);
}

async function main() {
  installPlaintextCleanupHandlers();
  const args = parseArgs(process.argv.slice(2));
  const result = await restoreLocal(args);
  cleanupRestorePlaintext(result.temp);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`\n  ${error instanceof BackupError ? error.message : error.message}\n`);
    process.exit(1);
  });
}

export { localCredentials, LOCAL_DB };
