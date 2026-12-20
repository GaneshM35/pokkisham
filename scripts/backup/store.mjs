import {
  chmodSync,
  copyFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { BACKUP_ID } from './constants.mjs';
import { BackupError } from './errors.mjs';
import { sha256File } from './hash.mjs';
import { ensurePrivateDir } from './paths.mjs';

export function backupPaths(root, backupId) {
  const dir = path.join(root, 'development');
  return {
    dir,
    archive: path.join(dir, `${backupId}.tar.age`),
    meta: path.join(dir, `${backupId}.meta.json`),
    knownGood: path.join(dir, 'known-good.json'),
  };
}

export function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function listBackups(root) {
  const dir = path.join(root, 'development');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.meta.json'))
    .map((name) => readJson(path.join(dir, name)))
    .filter((meta) => BACKUP_ID.test(meta.backupId));
}

export function readKnownGood(root) {
  const file = path.join(root, 'development', 'known-good.json');
  return existsSync(file) ? readJson(file) : null;
}

export async function copyArchive(sourceArchive, sourceMeta, destRoot, backupId) {
  const dest = backupPaths(destRoot, backupId);
  ensurePrivateDir(dest.dir);
  copyFileSync(sourceArchive, dest.archive);
  chmodSync(dest.archive, 0o600);
  copyFileSync(sourceMeta, dest.meta);
  chmodSync(dest.meta, 0o600);
  const sourceHash = await sha256File(sourceArchive);
  const destHash = await sha256File(dest.archive);
  if (sourceHash !== destHash) {
    throw new BackupError('Secondary copy checksum does not match the primary archive.');
  }
  return destHash;
}

export function removeBackup(root, backupId) {
  const paths = backupPaths(root, backupId);
  rmSync(paths.archive, { force: true });
  rmSync(paths.meta, { force: true });
}
