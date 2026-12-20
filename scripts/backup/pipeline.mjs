import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTar, extractTar } from './archive.mjs';
import {
  removePlaintext,
  restrictPlaintextTree,
  sweepAbandonedPlaintext,
  trackPlaintext,
  untrackPlaintext,
} from './cleanup.mjs';
import { REQUIRED_DUMP_FILES } from './constants.mjs';
import { decryptFile, encryptFile } from './crypto.mjs';
import { BackupError } from './errors.mjs';
import { sha256File } from './hash.mjs';
import { info } from './log.mjs';
import { assertKeySeparated, assertSecondaryReady, ensurePrivateDir } from './paths.mjs';
import { selectRetainedBackups } from './retention.mjs';
import { backupPaths, copyArchive, listBackups, removeBackup, writeJson } from './store.mjs';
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

function discardUnreplicatedArchive(primaryDir, backupId) {
  const primary = backupPaths(primaryDir, backupId);
  if (existsSync(primary.meta)) {
    try {
      const meta = JSON.parse(readFileSync(primary.meta, 'utf8'));
      if (meta.status === 'good') return;
    } catch {
      // Unreadable metadata is not treated as a successful backup.
    }
  }
  if (existsSync(primary.knownGood)) {
    try {
      const known = JSON.parse(readFileSync(primary.knownGood, 'utf8'));
      if (known.backupId === backupId) return;
    } catch {
      // Leave recovery material in place if the known-good marker cannot be read.
    }
  }
  if (existsSync(primary.archive) || existsSync(primary.meta)) {
    removeBackup(primaryDir, backupId);
  }
}

export async function verifyEncryptedBackup({ archive, keyFile, cleanup = removePlaintext }) {
  sweepAbandonedPlaintext();
  const temp = mkdtempSync(path.join(tmpdir(), 'pokkisham-backup-verify-'));
  chmodSync(temp, 0o700);
  trackPlaintext(temp);
  const tarFile = path.join(temp, 'backup.tar');
  const extracted = path.join(temp, 'extracted');
  mkdirSync(extracted, { mode: 0o700 });
  let manifest;
  let failure;
  try {
    decryptFile(archive, tarFile, keyFile);
    extractTar(tarFile, extracted);
    manifest = await verifyManifest(extracted);
  } catch (error) {
    failure = error;
  }
  try {
    cleanup(temp);
    untrackPlaintext(temp);
  } catch (error) {
    throw error instanceof BackupError
      ? error
      : new BackupError('Plaintext cleanup failed. The backup cannot be marked successful.');
  }
  if (failure) throw failure;
  return manifest;
}

export async function applyRetention(primaryDir, secondaryDir, knownGoodId) {
  const backups = listBackups(primaryDir);
  const decision = selectRetainedBackups(backups, knownGoodId);
  if (decision.remove.length === 0) return decision;

  const newest = backups
    .filter((backup) => backup.status === 'good')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  if (!newest) throw new BackupError('Retention stopped because no known-good backup exists.');

  const newestPaths = backupPaths(primaryDir, newest.backupId);
  const newestHash = await sha256File(newestPaths.archive);
  if (newestHash !== newest.archiveSha256) {
    throw new BackupError('Retention stopped because the newest backup failed its checksum.');
  }

  for (const backupId of decision.remove) {
    if (backupId === knownGoodId || backupId === newest.backupId) continue;
    removeBackup(primaryDir, backupId);
    if (secondaryDir) removeBackup(secondaryDir, backupId);
  }
  return decision;
}

export async function createBackup(options) {
  const {
    target,
    primaryDir,
    secondaryDir,
    keyFile,
    allowSameDeviceSecondary = false,
    adapters,
    now = () => new Date(),
    interruptAfter = null,
    cleanup = removePlaintext,
  } = options;

  const ref = resolveBackupTarget(target, options.targets);
  ensurePrivateDir(primaryDir);
  assertKeySeparated(keyFile, [primaryDir, secondaryDir].filter(Boolean));
  assertSecondaryReady(primaryDir, secondaryDir, allowSameDeviceSecondary);

  const workRoot = path.join(primaryDir, '.work');
  sweepAbandonedPlaintext({ workRoots: [workRoot] });

  const backupId = backupIdFrom(now());
  const workDir = path.join(workRoot, backupId);
  ensurePrivateDir(workDir);
  trackPlaintext(workRoot);

  const step = (name) => {
    if (interruptAfter === name) {
      throw new BackupError('Backup interrupted.');
    }
  };

  try {
    info(`Backup ${backupId}: reading development inventory.`);
    const before = await adapters.readInventory(ref);
    if (before.bucketPublic !== false) {
      throw new BackupError('Documents bucket is not private. Backup stopped.');
    }
    step('inventory');

    info(`Backup ${backupId}: dumping database.`);
    await adapters.dumpDatabase(ref, workDir);
    step('database');

    info(`Backup ${backupId}: dumping Auth data.`);
    await adapters.dumpAuth(ref, workDir);
    writeFileSync(path.join(workDir, 'auth-custom.sql'), await adapters.readAuthCustomSql(ref), {
      mode: 0o600,
    });
    step('auth');

    info(`Backup ${backupId}: dumping Storage metadata.`);
    await adapters.dumpStorageMetadata(ref, workDir);
    step('storage-metadata');

    info(`Backup ${backupId}: copying Storage objects.`);
    const downloadDir = await adapters.copyStorageObjects(ref, workDir);
    const downloaded = adapters.listDownloadedObjects(downloadDir);
    placeStorageFiles(workDir, downloaded);
    cleanup(downloadDir);
    step('storage-bytes');

    restrictPlaintextTree(workDir);

    const after = await adapters.readInventory(ref);
    const beforePaths = (before.objects ?? []).map((object) => object.path).join('\n');
    const afterPaths = (after.objects ?? []).map((object) => object.path).join('\n');
    if (beforePaths !== afterPaths || before.authUsers !== after.authUsers) {
      throw new BackupError('Source data changed during the backup. Run it again.');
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
    step('verified-plaintext');

    const tarFile = path.join(workRoot, `${backupId}.tar`);
    createTar(workDir, tarFile);
    const primary = backupPaths(primaryDir, backupId);
    ensurePrivateDir(primary.dir);
    encryptFile(tarFile, primary.archive, keyFile);
    cleanup(tarFile);
    step('encrypted');

    await verifyEncryptedBackup({ archive: primary.archive, keyFile, cleanup });
    const archiveSha256 = await sha256File(primary.archive);
    const archiveBytes = statSync(primary.archive).size;
    step('decrypt-verified');

    cleanup(workRoot);
    untrackPlaintext(workRoot);

    const meta = {
      backupId,
      target: 'development',
      createdAt,
      status: 'encrypted-unreplicated',
      archiveSha256,
      archiveBytes,
      objectCount: objects.length,
      authUsers: Number(after.authUsers),
      mfaFactors: Number(after.mfaFactors),
    };
    writeJson(primary.meta, meta);

    await copyArchive(primary.archive, primary.meta, secondaryDir, backupId);
    meta.status = 'good';
    writeJson(primary.meta, meta);
    writeJson(backupPaths(secondaryDir, backupId).meta, meta);
    writeJson(primary.knownGood, { backupId, archiveSha256, verifiedAt: new Date().toISOString() });
    writeJson(backupPaths(secondaryDir, backupId).knownGood, {
      backupId,
      archiveSha256,
      verifiedAt: new Date().toISOString(),
    });

    await applyRetention(primaryDir, secondaryDir, backupId);
    info(
      `Backup ${backupId} verified. Objects: ${objects.length}. Archive bytes: ${archiveBytes}.`,
    );
    return meta;
  } catch (error) {
    try {
      cleanup(workRoot);
      untrackPlaintext(workRoot);
    } catch (cleanupError) {
      discardUnreplicatedArchive(primaryDir, backupId);
      throw cleanupError instanceof BackupError
        ? cleanupError
        : new BackupError('Plaintext cleanup failed. The backup cannot be marked successful.');
    }
    discardUnreplicatedArchive(primaryDir, backupId);
    throw error instanceof BackupError ? error : new BackupError(error.message);
  }
}
