import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../supabase-targets.mjs';
import { DEFAULT_KEY_FILE, DEFAULT_PRIMARY_DIR } from './constants.mjs';

const LOCAL_CONFIG = 'backend/backup/config.local.json';

export function loadBackupConfig(env = process.env) {
  const file = path.join(repoRoot, LOCAL_CONFIG);
  const local = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  return {
    primaryDir: env.POKKISHAM_BACKUP_DIR || local.primaryDir || DEFAULT_PRIMARY_DIR,
    secondaryDir: env.POKKISHAM_BACKUP_SECONDARY_DIR || local.secondaryDir || '',
    keyFile: env.POKKISHAM_BACKUP_KEY_FILE || local.keyFile || DEFAULT_KEY_FILE,
    allowSameDeviceSecondary: env.POKKISHAM_BACKUP_TEST === '1',
  };
}
