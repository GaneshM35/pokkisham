import os from 'node:os';
import path from 'node:path';

/** Hosted development project. Phase 4B backups may target only this ref. */
export const DEVELOPMENT_PROJECT_REF = 'twtznzcaqaihjwlwyhqn';

/** Singapore production project. Backup commands must never contact it. */
export const BLOCKED_PROJECT_REFS = Object.freeze(['ccvjxewrqtdzeafyslqu']);

export const DOCUMENT_BUCKET = 'documents';

export const RETENTION = Object.freeze({
  daily: 14,
  weekly: 8,
  monthly: 12,
});

export const DEFAULT_PRIMARY_DIR = path.join(os.homedir(), 'PokkishamBackups');
export const DEFAULT_REHEARSAL_DIR = path.join(os.homedir(), 'PokkishamRehearsal');
export const DEFAULT_KEY_FILE = path.join(
  os.homedir(),
  '.pokkisham',
  'backup-keys',
  'development.agekey',
);

export const BACKUP_ID = /^\d{8}T\d{6}Z$/;

export const REQUIRED_DUMP_FILES = Object.freeze([
  'roles.sql',
  'schema.sql',
  'app-data.sql',
  'auth-data.sql',
  'storage-metadata.sql',
  'history-schema.sql',
  'history-data.sql',
  'auth-custom.sql',
]);
