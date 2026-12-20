import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_KEY_FILE } from './constants.mjs';
import { BackupError } from './errors.mjs';
import { ensurePrivateDir } from './paths.mjs';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
  if (result.status !== 0) {
    throw new BackupError(`${command} failed.`);
  }
  return result.stdout ?? '';
}

export function requireAge() {
  const age = spawnSync('age', ['--version'], { encoding: 'utf8' });
  const keygen = spawnSync('age-keygen', ['-h'], { encoding: 'utf8' });
  if (age.error || keygen.error) {
    throw new BackupError('age and age-keygen are required. Install them with: brew install age');
  }
}

export function generateKey(keyFile = DEFAULT_KEY_FILE) {
  requireAge();
  if (existsSync(keyFile)) {
    throw new BackupError('Encryption key already exists. Refusing to overwrite it.');
  }
  ensurePrivateDir(path.dirname(keyFile));
  run('age-keygen', ['-o', keyFile]);
  chmodSync(keyFile, 0o600);
  return publicRecipient(keyFile);
}

export function publicRecipient(keyFile) {
  requireAge();
  return run('age-keygen', ['-y', keyFile]).trim();
}

export function encryptFile(source, dest, keyFile) {
  requireAge();
  const recipient = publicRecipient(keyFile);
  mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  run('age', ['-r', recipient, '-o', dest, source]);
  chmodSync(dest, 0o600);
}

export function decryptFile(source, dest, keyFile) {
  requireAge();
  mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  const result = spawnSync('age', ['-d', '-i', keyFile, '-o', dest, source], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    throw new BackupError('Decryption failed. The key is wrong or the archive is damaged.');
  }
  chmodSync(dest, 0o600);
}

export function readKeyPresence(keyFile) {
  if (!existsSync(keyFile)) return false;
  const text = readFileSync(keyFile, 'utf8');
  return text.includes('AGE-SECRET-KEY-');
}

export function writePublicRecipient(file, recipient) {
  writeFileSync(file, `${recipient}\n`, { mode: 0o644 });
}
