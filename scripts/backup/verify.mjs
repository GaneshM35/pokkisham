import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { REQUIRED_DUMP_FILES } from './constants.mjs';
import { BackupError } from './errors.mjs';
import { sha256File } from './hash.mjs';
import { countCopyRows } from './sql.mjs';

const SHA256_HEX = /^[0-9a-f]{64}$/i;

function walk(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full, rel));
    else if (entry.isFile()) found.push(rel);
  }
  return found;
}

function isObjectRecord(object) {
  return (
    object &&
    typeof object === 'object' &&
    typeof object.path === 'string' &&
    object.path.length > 0 &&
    Number.isFinite(Number(object.size)) &&
    typeof object.sha256 === 'string' &&
    SHA256_HEX.test(object.sha256)
  );
}

export function readBackupManifest(workDir) {
  const manifestPath = path.join(workDir, 'manifest.json');
  if (!existsSync(manifestPath)) throw new BackupError('Backup manifest is missing.');
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    throw new BackupError('Backup manifest is malformed.');
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new BackupError('Backup manifest is malformed.');
  }
  if (!Array.isArray(manifest.files) || !Array.isArray(manifest.objects)) {
    throw new BackupError('Backup manifest is malformed.');
  }
  return manifest;
}

export function requireManifestForStorage(manifest, storageObjectCount = 0) {
  if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.objects)) {
    throw new BackupError('A valid backup manifest is required whenever Storage objects exist.');
  }
  if (storageObjectCount > 0 && manifest.objects.length === 0) {
    throw new BackupError('Storage objects exist, but the manifest lists none.');
  }
  if (
    manifest.counts &&
    Number.isFinite(Number(manifest.counts.storageObjects)) &&
    Number(manifest.counts.storageObjects) !== manifest.objects.length
  ) {
    throw new BackupError('Manifest Storage object count does not match the object list.');
  }
  for (const object of manifest.objects) {
    if (!isObjectRecord(object)) {
      throw new BackupError('Backup manifest is malformed.');
    }
  }
  return manifest;
}

export function verifyDumpFiles(workDir, inventory) {
  for (const file of REQUIRED_DUMP_FILES) {
    const full = path.join(workDir, file);
    if (!existsSync(full) || statSync(full).size === 0) {
      throw new BackupError(`Backup is missing ${file}.`);
    }
  }

  const schema = readFileSync(path.join(workDir, 'schema.sql'), 'utf8');
  const appData = readFileSync(path.join(workDir, 'app-data.sql'), 'utf8');
  const authData = readFileSync(path.join(workDir, 'auth-data.sql'), 'utf8');
  const storageMeta = readFileSync(path.join(workDir, 'storage-metadata.sql'), 'utf8');
  const history = readFileSync(path.join(workDir, 'history-data.sql'), 'utf8');
  const custom = readFileSync(path.join(workDir, 'auth-custom.sql'), 'utf8');

  if (!/families/i.test(schema) || !/row level security/i.test(schema)) {
    throw new BackupError('Schema dump is missing application tables or RLS.');
  }
  if (!/documents/i.test(appData)) {
    throw new BackupError('Application data dump is missing document metadata.');
  }
  if (!/users/i.test(authData) || !/mfa_factors/i.test(authData)) {
    throw new BackupError('Auth dump is missing users or MFA factors.');
  }
  if (!/documents/i.test(storageMeta)) {
    throw new BackupError('Storage metadata dump is missing the documents bucket.');
  }
  if (!/schema_migrations/i.test(history) && !/[0-9]{14}/.test(history)) {
    throw new BackupError('Migration history dump is empty.');
  }
  if (!/on_auth_user_created/.test(custom)) {
    throw new BackupError('Custom Auth trigger dump is missing.');
  }

  const authUsers = countCopyRows(authData, 'auth', 'users');
  const mfaFactors = countCopyRows(authData, 'auth', 'mfa_factors');
  const documents = countCopyRows(appData, 'public', 'documents');
  if (authUsers !== null && authUsers !== Number(inventory.authUsers)) {
    throw new BackupError('Auth user count in the dump does not match the database.');
  }
  if (mfaFactors !== null && mfaFactors !== Number(inventory.mfaFactors)) {
    throw new BackupError('MFA factor count in the dump does not match the database.');
  }
  if (documents !== null && documents !== Number(inventory.documents)) {
    throw new BackupError('Document count in the dump does not match the database.');
  }
}

export async function verifyStorageCopy(workDir, inventory, downloaded) {
  if (inventory.bucketPublic !== false) {
    throw new BackupError('Documents bucket is not private. Backup stopped.');
  }

  const expected = new Map((inventory.objects ?? []).map((object) => [object.path, object]));
  const versions = new Map((inventory.versions ?? []).map((version) => [version.path, version]));
  const seen = new Set();
  const records = [];

  for (const object of downloaded) {
    if (seen.has(object.path)) {
      throw new BackupError('Storage backup contains a duplicate object path.');
    }
    seen.add(object.path);
    const meta = expected.get(object.path);
    if (!meta) {
      throw new BackupError('Storage backup contains an unexpected object.');
    }
    const size = statSync(object.file).size;
    if (Number(meta.size) !== size) {
      throw new BackupError('A Storage object size does not match its metadata.');
    }
    const sha256 = await sha256File(object.file);
    const version = versions.get(object.path);
    if (version?.sha256 && version.sha256 !== sha256) {
      throw new BackupError('A Storage object checksum does not match document history.');
    }
    if (version?.size != null && Number(version.size) !== size) {
      throw new BackupError('A Storage object size does not match document history.');
    }
    records.push({
      path: object.path,
      size,
      mimeType: meta.mime ?? version?.mime ?? null,
      sha256,
    });
  }

  for (const objectPath of expected.keys()) {
    if (!seen.has(objectPath)) {
      throw new BackupError('A Storage object listed in metadata is missing from the backup.');
    }
  }

  for (const version of inventory.versions ?? []) {
    if (version.status === 'available' && !seen.has(version.path)) {
      throw new BackupError('An available document version has no stored object.');
    }
  }

  const copied = walk(path.join(workDir, 'storage', 'documents'));
  if (copied.length !== records.length) {
    throw new BackupError('Storage backup file count does not match the inventory.');
  }
  const copiedSet = new Set(copied);
  for (const objectPath of expected.keys()) {
    if (!copiedSet.has(objectPath)) {
      throw new BackupError('A Storage object listed in metadata is missing from the backup.');
    }
  }
  for (const objectPath of copied) {
    if (!expected.has(objectPath)) {
      throw new BackupError('Storage backup contains an unexpected object.');
    }
  }
  return records;
}

export async function verifyManifest(workDir) {
  const manifest = readBackupManifest(workDir);
  requireManifestForStorage(manifest, manifest.objects.length);

  const allowedRootFiles = new Set([...REQUIRED_DUMP_FILES, 'manifest.json']);
  for (const file of walk(workDir)) {
    if (file.startsWith('storage/documents/')) continue;
    if (!allowedRootFiles.has(file)) {
      throw new BackupError('Backup contains an unexpected file.');
    }
  }

  for (const file of manifest.files) {
    if (!file?.path || !Number.isFinite(Number(file.size)) || !SHA256_HEX.test(file.sha256 || '')) {
      throw new BackupError('Backup manifest is malformed.');
    }
    const full = path.join(workDir, file.path);
    if (!existsSync(full)) throw new BackupError('Manifest lists a missing backup file.');
    const size = statSync(full).size;
    const sha256 = await sha256File(full);
    if (size !== file.size || sha256 !== file.sha256) {
      throw new BackupError('Backup file checksum does not match the manifest.');
    }
  }

  const listedFiles = new Set(manifest.files.map((file) => file.path));
  for (const required of REQUIRED_DUMP_FILES) {
    if (!listedFiles.has(required)) {
      throw new BackupError('Backup manifest is missing a required dump file.');
    }
  }

  const copied = walk(path.join(workDir, 'storage', 'documents'));
  if (copied.length > 0) {
    requireManifestForStorage(manifest, copied.length);
  }
  if (copied.length !== manifest.objects.length) {
    throw new BackupError('Storage object count does not match the manifest.');
  }

  const expected = new Map(manifest.objects.map((object) => [object.path, object]));
  for (const object of manifest.objects) {
    const full = path.join(workDir, 'storage', 'documents', object.path);
    if (!existsSync(full)) throw new BackupError('Manifest lists a missing Storage object.');
    const size = statSync(full).size;
    const sha256 = await sha256File(full);
    if (size !== object.size) {
      throw new BackupError('Storage object size does not match the manifest.');
    }
    if (sha256 !== object.sha256) {
      throw new BackupError('Storage object checksum does not match the manifest.');
    }
  }
  for (const objectPath of copied) {
    if (!expected.has(objectPath)) {
      throw new BackupError('Backup contains an unexpected Storage object.');
    }
  }
  return manifest;
}
