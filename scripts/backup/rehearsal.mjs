import { chmodSync, copyFileSync, existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createTar } from './archive.mjs';
import {
  removePlaintext,
  restrictPlaintextTree,
  sweepAbandonedPlaintext,
  trackPlaintext,
  untrackPlaintext,
} from './cleanup.mjs';
import { DEFAULT_PRIMARY_DIR, DEFAULT_REHEARSAL_DIR, REQUIRED_DUMP_FILES } from './constants.mjs';
import { encryptFile } from './crypto.mjs';
import { BackupError } from './errors.mjs';
import { sha256File } from './hash.mjs';
import { info } from './log.mjs';
import { assertKeySeparated, ensurePrivateDir, isInside } from './paths.mjs';
import { verifyEncryptedBackup } from './pipeline.mjs';
import { backupPaths, writeJson } from './store.mjs';
import { resolveBackupTarget } from './target.mjs';
import { verifyDumpFiles, verifyManifest, verifyStorageCopy } from './verify.mjs';

function backupIdFrom(date) {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function placeStorageFiles(workDir, downloaded) {
  const destRoot = path.join(workDir, 'storage', 'documents');
  ensurePrivateDir(destRoot);
  for (const object of downloaded) {
    const dest = path.join(destRoot, object.path);
    ensurePrivateDir(path.dirname(dest));
    copyFileSync(object.file, dest);
    chmodSync(dest, 0o600);
  }
}

async function hashDumpFiles(workDir) {
  const files = [];
  for (const name of REQUIRED_DUMP_FILES) {
    const full = path.join(workDir, name);
    files.push({
      path: name,
      size: statSync(full).size,
      sha256: await sha256File(full),
    });
  }
  return files;
}

function assertRehearsalDir(rehearsalDir, primaryDir) {
  if (!rehearsalDir) throw new BackupError('Rehearsal directory is missing.');
  if (isInside(rehearsalDir, primaryDir) || isInside(primaryDir, rehearsalDir)) {
    throw new BackupError(
      'Rehearsal backups must not be written into the operational backup directory.',
    );
  }
  if (path.resolve(rehearsalDir) === path.resolve(DEFAULT_PRIMARY_DIR)) {
    throw new BackupError('Rehearsal backups must not use the operational backup directory.');
  }
}

/**
 * Creates a single-copy encrypted backup for a local restore rehearsal.
 * This never marks an operational backup good and never runs retention.
 */
export async function createRehearsalBackup(options) {
  const {
    target,
    rehearsalOnly = false,
    rehearsalDir = DEFAULT_REHEARSAL_DIR,
    primaryDir = DEFAULT_PRIMARY_DIR,
    keyFile,
    adapters,
    now = () => new Date(),
    cleanup = removePlaintext,
  } = options;

  if (!rehearsalOnly) {
    throw new BackupError('Rehearsal backup requires explicit --rehearsal-only confirmation.');
  }

  const ref = resolveBackupTarget(target, options.targets);
  assertRehearsalDir(rehearsalDir, primaryDir);
  ensurePrivateDir(rehearsalDir);
  assertKeySeparated(keyFile, [rehearsalDir, primaryDir]);

  const workRoot = path.join(rehearsalDir, '.work');
  sweepAbandonedPlaintext({ workRoots: [workRoot] });

  const backupId = backupIdFrom(now());
  const workDir = path.join(workRoot, backupId);
  ensurePrivateDir(workDir);
  trackPlaintext(workRoot);

  const archive = path.join(rehearsalDir, 'development', `${backupId}.tar.age`);
  const metaPath = path.join(rehearsalDir, 'development', `${backupId}.meta.json`);

  try {
    info(`Rehearsal ${backupId}: reading development inventory.`);
    const before = await adapters.readInventory(ref);
    if (before.bucketPublic !== false) {
      throw new BackupError('Documents bucket is not private. Rehearsal backup stopped.');
    }

    info(`Rehearsal ${backupId}: dumping database.`);
    await adapters.dumpDatabase(ref, workDir);

    info(`Rehearsal ${backupId}: dumping Auth data.`);
    await adapters.dumpAuth(ref, workDir);
    writeFileSync(path.join(workDir, 'auth-custom.sql'), await adapters.readAuthCustomSql(ref), {
      mode: 0o600,
    });

    info(`Rehearsal ${backupId}: dumping Storage metadata.`);
    await adapters.dumpStorageMetadata(ref, workDir);

    info(`Rehearsal ${backupId}: copying Storage objects.`);
    const downloadDir = await adapters.copyStorageObjects(ref, workDir);
    const downloaded = adapters.listDownloadedObjects(downloadDir);
    placeStorageFiles(workDir, downloaded);
    cleanup(downloadDir);

    restrictPlaintextTree(workDir);

    const after = await adapters.readInventory(ref);
    const beforePaths = (before.objects ?? []).map((object) => object.path).join('\n');
    const afterPaths = (after.objects ?? []).map((object) => object.path).join('\n');
    if (beforePaths !== afterPaths || before.authUsers !== after.authUsers) {
      throw new BackupError('Source data changed during the rehearsal backup. Run it again.');
    }

    const remotePaths = (await adapters.listRemoteStoragePaths(ref)).slice().sort();
    const inventoryPaths = (after.objects ?? [])
      .map((object) => object.path)
      .slice()
      .sort();
    if (remotePaths.join('\n') !== inventoryPaths.join('\n')) {
      throw new BackupError('Storage listing does not match Storage metadata.');
    }

    verifyDumpFiles(workDir, after);
    const objects = await verifyStorageCopy(
      workDir,
      after,
      downloaded.map((object) => ({
        path: object.path,
        file: path.join(workDir, 'storage', 'documents', object.path),
      })),
    );

    const createdAt = now().toISOString();
    const manifest = {
      backupId,
      target: 'development',
      purpose: 'rehearsal-only',
      projectRef: ref,
      createdAt,
      counts: {
        authUsers: Number(after.authUsers),
        mfaFactors: Number(after.mfaFactors),
        documents: Number(after.documents),
        documentVersions: Number(after.documentVersions),
        storageObjects: objects.length,
      },
      migrations: after.migrations ?? [],
      files: await hashDumpFiles(workDir),
      objects: objects.map((object) => ({ ...object, backedUpAt: createdAt })),
    };
    writeFileSync(path.join(workDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, {
      mode: 0o600,
    });
    await verifyManifest(workDir);

    const tarFile = path.join(workRoot, `${backupId}.tar`);
    createTar(workDir, tarFile);
    ensurePrivateDir(path.dirname(archive));
    encryptFile(tarFile, archive, keyFile);
    cleanup(tarFile);

    await verifyEncryptedBackup({ archive, keyFile, cleanup });
    const archiveSha256 = await sha256File(archive);
    const archiveBytes = statSync(archive).size;
    const meta = {
      backupId,
      target: 'development',
      purpose: 'rehearsal-only',
      createdAt,
      status: 'rehearsal-only',
      operational: false,
      archiveSha256,
      archiveBytes,
      objectCount: objects.length,
      authUsers: Number(after.authUsers),
      mfaFactors: Number(after.mfaFactors),
    };

    cleanup(workRoot);
    untrackPlaintext(workRoot);
    writeJson(metaPath, meta);

    const operationalKnownGood = backupPaths(primaryDir, backupId).knownGood;
    if (existsSync(operationalKnownGood)) {
      throw new BackupError('Rehearsal backup refused to touch an operational known-good marker.');
    }

    info(
      `Rehearsal backup ${backupId} verified. Status: rehearsal-only. Objects: ${objects.length}. Archive bytes: ${archiveBytes}.`,
    );
    return { ...meta, archive };
  } catch (error) {
    let cleanupError = null;
    try {
      cleanup(workRoot);
      untrackPlaintext(workRoot);
    } catch (caught) {
      cleanupError =
        caught instanceof BackupError
          ? caught
          : new BackupError('Plaintext cleanup failed. The backup cannot be marked successful.');
    }
    if (!existsSync(metaPath) && existsSync(archive)) {
      rmSync(archive, { force: true });
    }
    if (cleanupError) throw cleanupError;
    throw error instanceof BackupError ? error : new BackupError(error.message);
  }
}
