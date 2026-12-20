#!/usr/bin/env node
/**
 * Development-only encrypted backups for Pokkisham.
 *
 *   node scripts/backup.mjs keygen
 *   node scripts/backup.mjs create --target development
 *   node scripts/backup.mjs verify --target development [--id <backupId>]
 *   node scripts/backup.mjs retain --target development
 *   node scripts/backup.mjs rehearsal --target development --rehearsal-only
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { installPlaintextCleanupHandlers, sweepAbandonedPlaintext } from './backup/cleanup.mjs';
import { loadBackupConfig } from './backup/config.mjs';
import { generateKey, publicRecipient, readKeyPresence } from './backup/crypto.mjs';
import { BackupError } from './backup/errors.mjs';
import { info } from './backup/log.mjs';
import { applyRetention, createBackup, verifyEncryptedBackup } from './backup/pipeline.mjs';
import { createRehearsalBackup } from './backup/rehearsal.mjs';
import { DEFAULT_REHEARSAL_DIR } from './backup/constants.mjs';
import {
  copyStorageObjects,
  dumpAuth,
  dumpDatabase,
  dumpStorageMetadata,
  listDownloadedObjects,
  listRemoteStoragePaths,
  readAuthCustomSql,
  readInventory,
} from './backup/supabase-ops.mjs';
import { backupPaths, listBackups, readKnownGood } from './backup/store.mjs';
import { resolveBackupTarget } from './backup/target.mjs';
import { sha256File } from './backup/hash.mjs';

function parseArgs(argv) {
  const [command, ...rest] = argv;
  let target;
  let id;
  let rehearsalOnly = false;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--target') target = rest[++i];
    else if (arg.startsWith('--target=')) target = arg.slice('--target='.length);
    else if (arg === '--id') id = rest[++i];
    else if (arg.startsWith('--id=')) id = arg.slice('--id='.length);
    else if (arg === '--rehearsal-only') rehearsalOnly = true;
    else throw new BackupError(`Unknown argument "${arg}".`);
  }
  return { command, target, id, rehearsalOnly };
}

const liveAdapters = {
  readInventory,
  dumpDatabase,
  dumpAuth,
  dumpStorageMetadata,
  readAuthCustomSql,
  copyStorageObjects,
  listDownloadedObjects,
  listRemoteStoragePaths,
};

async function main() {
  const { command, target, id, rehearsalOnly } = parseArgs(process.argv.slice(2));
  const config = loadBackupConfig();

  if (command === 'keygen') {
    const recipient = generateKey(config.keyFile);
    info(`Created backup key at ${config.keyFile}`);
    info(`Public recipient: ${recipient}`);
    info('Copy the private key to a password manager and one offline copy now.');
    info('Do not store the key in the backup directories or in Git.');
    return;
  }

  resolveBackupTarget(target);

  const rehearsalDir = process.env.POKKISHAM_REHEARSAL_DIR || DEFAULT_REHEARSAL_DIR;
  installPlaintextCleanupHandlers();
  sweepAbandonedPlaintext({
    workRoots: [path.join(config.primaryDir, '.work'), path.join(rehearsalDir, '.work')],
  });

  if (command === 'create') {
    if (!readKeyPresence(config.keyFile)) {
      throw new BackupError('Backup encryption key is missing. Run npm run backup:keygen.');
    }
    await createBackup({ ...config, target, adapters: liveAdapters });
    return;
  }

  if (command === 'rehearsal') {
    if (!rehearsalOnly) {
      throw new BackupError('Rehearsal backup requires explicit --rehearsal-only confirmation.');
    }
    if (!readKeyPresence(config.keyFile)) {
      throw new BackupError('Backup encryption key is missing. Run npm run backup:keygen.');
    }
    await createRehearsalBackup({
      target,
      rehearsalOnly: true,
      rehearsalDir,
      primaryDir: config.primaryDir,
      keyFile: config.keyFile,
      adapters: liveAdapters,
    });
    return;
  }

  if (command === 'verify') {
    const known = readKnownGood(config.primaryDir);
    const backupId = id || known?.backupId;
    if (!backupId) throw new BackupError('No backup id given and no known-good backup exists.');
    const primary = backupPaths(config.primaryDir, backupId);
    if (!existsSync(primary.archive)) throw new BackupError('Backup archive is missing.');
    const archiveSha256 = await sha256File(primary.archive);
    if (existsSync(primary.meta)) {
      const meta = JSON.parse(readFileSync(primary.meta, 'utf8'));
      if (meta.archiveSha256 && meta.archiveSha256 !== archiveSha256) {
        throw new BackupError('Backup archive checksum does not match the recorded metadata.');
      }
    }
    const manifest = await verifyEncryptedBackup({
      archive: primary.archive,
      keyFile: config.keyFile,
    });
    info(`Verified backup ${manifest.backupId}. Objects: ${manifest.objects.length}.`);
    if (!config.secondaryDir) {
      throw new BackupError(
        'Set POKKISHAM_BACKUP_SECONDARY_DIR to verify the secondary operational copy.',
      );
    }
    const secondary = backupPaths(config.secondaryDir, backupId);
    if (!existsSync(secondary.archive)) {
      throw new BackupError('Secondary copy of this backup is missing.');
    }
    const secondaryHash = await sha256File(secondary.archive);
    if (secondaryHash !== archiveSha256) {
      throw new BackupError('Secondary copy checksum does not match the primary archive.');
    }
    info('Secondary copy checksum matches.');
    return;
  }

  if (command === 'retain') {
    const known = readKnownGood(config.primaryDir);
    if (!known) throw new BackupError('Retention refused: no known-good backup exists.');
    const decision = await applyRetention(config.primaryDir, config.secondaryDir, known.backupId);
    info(`Retention kept ${decision.keep.length} backup(s) and removed ${decision.remove.length}.`);
    return;
  }

  if (command === 'status') {
    const backups = listBackups(config.primaryDir);
    const known = readKnownGood(config.primaryDir);
    info(`Backups found: ${backups.length}. Known-good: ${known?.backupId ?? 'none'}.`);
    if (existsSync(config.keyFile)) info(`Key recipient: ${publicRecipient(config.keyFile)}`);
    return;
  }

  throw new BackupError(
    'Usage: backup.mjs <keygen|create|verify|retain|status|rehearsal> --target development [--rehearsal-only]',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`\n  ${error instanceof BackupError ? error.message : error.message}\n`);
    process.exit(1);
  });
}
