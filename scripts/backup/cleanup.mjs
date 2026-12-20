import { chmodSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BackupError } from './errors.mjs';

export const PLAINTEXT_TEMP_PREFIXES = Object.freeze([
  'pokkisham-backup-verify-',
  'pokkisham-restore-',
  'pokkisham-backup-sql-',
]);

const tracked = new Set();
let handlersInstalled = false;

function resolved(target) {
  return path.resolve(target);
}

export function trackPlaintext(target) {
  if (target) tracked.add(resolved(target));
}

export function untrackPlaintext(target) {
  if (target) tracked.delete(resolved(target));
}

export function restrictPlaintextTree(root) {
  if (!root || !existsSync(root)) return;
  const walk = (current) => {
    const stats = statSync(current);
    if (stats.isDirectory()) {
      chmodSync(current, 0o700);
      for (const name of readdirSync(current)) walk(path.join(current, name));
      return;
    }
    if (stats.isFile()) chmodSync(current, 0o600);
  };
  walk(root);
}

/**
 * Removes a plaintext working path. This deletes files; it does not claim
 * secure erasure on SSDs or other flash storage.
 */
export function removePlaintext(target) {
  if (!target) return;
  const full = resolved(target);
  if (!existsSync(full)) {
    tracked.delete(full);
    return;
  }
  try {
    rmSync(full, { recursive: true, force: true });
  } catch {
    throw new BackupError('Plaintext cleanup failed. The backup cannot be marked successful.');
  }
  if (existsSync(full)) {
    throw new BackupError('Plaintext cleanup failed. The backup cannot be marked successful.');
  }
  tracked.delete(full);
}

export function sweepAbandonedPlaintext({ workRoots = [], tempDir = tmpdir() } = {}) {
  for (const root of workRoots) {
    if (root) removePlaintext(root);
  }
  if (!tempDir || !existsSync(tempDir)) return;
  for (const name of readdirSync(tempDir)) {
    if (PLAINTEXT_TEMP_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      removePlaintext(path.join(tempDir, name));
    }
  }
}

export function scrubTrackedPlaintext() {
  const failures = [];
  for (const target of [...tracked]) {
    try {
      removePlaintext(target);
    } catch {
      failures.push(target);
    }
  }
  return failures;
}

export function installPlaintextCleanupHandlers() {
  if (handlersInstalled) return;
  handlersInstalled = true;
  const scrubAndExit = () => {
    scrubTrackedPlaintext();
    process.exit(1);
  };
  process.on('SIGINT', scrubAndExit);
  process.on('SIGTERM', scrubAndExit);
  process.on('SIGHUP', scrubAndExit);
  process.on('exit', () => {
    scrubTrackedPlaintext();
  });
}
