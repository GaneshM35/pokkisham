import { chmodSync, existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../supabase-targets.mjs';
import { BackupError } from './errors.mjs';

export function ensurePrivateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

export function realOrResolve(value) {
  const resolved = path.resolve(value);
  return existsSync(resolved) ? realpathSync(resolved) : resolved;
}

export function isInside(child, parent) {
  const rel = path.relative(realOrResolve(parent), realOrResolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function assertKeySeparated(keyFile, locations) {
  if (!existsSync(keyFile)) {
    throw new BackupError(
      'Backup encryption key is missing. Run npm run backup:keygen, then copy the key offline.',
    );
  }
  const mode = statSync(keyFile).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new BackupError('Encryption key file permissions are too open. Use mode 600.');
  }
  if (isInside(keyFile, repoRoot)) {
    throw new BackupError('Encryption key must not be stored inside the repository.');
  }
  for (const location of locations) {
    if (location && isInside(keyFile, location)) {
      throw new BackupError('Encryption key must not be stored beside backup files.');
    }
  }
}

export function deviceId(targetPath) {
  const existing = existsSync(targetPath) ? targetPath : path.dirname(targetPath);
  return statSync(existing).dev;
}

export function assertSecondaryReady(primaryDir, secondaryDir, allowSameDevice) {
  if (!secondaryDir) {
    throw new BackupError(
      'Set POKKISHAM_BACKUP_SECONDARY_DIR to the external-drive backup directory.',
    );
  }
  if (!existsSync(secondaryDir) || !statSync(secondaryDir).isDirectory()) {
    throw new BackupError('Secondary backup directory is missing. Connect the external drive.');
  }
  if (isInside(secondaryDir, primaryDir) || isInside(primaryDir, secondaryDir)) {
    throw new BackupError(
      'Secondary backup directory must be separate from the primary directory.',
    );
  }
  if (!allowSameDevice && deviceId(primaryDir) === deviceId(secondaryDir)) {
    throw new BackupError(
      'Secondary backup directory is on the same disk as the primary copy. Use a separate external drive.',
    );
  }
}
