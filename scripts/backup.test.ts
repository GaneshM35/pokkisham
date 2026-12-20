import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { extractTar } from './backup/archive.mjs';
import {
  removePlaintext,
  scrubTrackedPlaintext,
  sweepAbandonedPlaintext,
  trackPlaintext,
} from './backup/cleanup.mjs';
import { decryptFile, generateKey } from './backup/crypto.mjs';
import { BackupError } from './backup/errors.mjs';
import { sha256File } from './backup/hash.mjs';
import { createBackup, verifyEncryptedBackup } from './backup/pipeline.mjs';
import { createRehearsalBackup } from './backup/rehearsal.mjs';
import { selectRetainedBackups } from './backup/retention.mjs';
import { backupPaths, readKnownGood } from './backup/store.mjs';
import { resolveBackupTarget } from './backup/target.mjs';
import { DEVELOPMENT_PROJECT_REF } from './backup/constants.mjs';
import { requireManifestForStorage, verifyManifest } from './backup/verify.mjs';

const temps: string[] = [];

function tempDir(prefix: string) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  chmodSync(dir, 0o700);
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

const targets = {
  development: DEVELOPMENT_PROJECT_REF,
  production: 'ccvjxewrqtdzeafyslqu',
};

function writeDump(dir: string, name: string, body: string) {
  writeFileSync(path.join(dir, name), body, { mode: 0o600 });
}

function syntheticAdapters(options: { missingObject?: boolean; extraObject?: boolean } = {}) {
  const objectBody = Buffer.from('%PDF-synthetic-backup-test');
  const inventory = {
    authUsers: 1,
    mfaFactors: 1,
    documents: 1,
    documentVersions: 1,
    bucketPublic: false,
    migrations: ['20261218120000'],
    objects: [
      { path: 'family/document/version', size: objectBody.length, mime: 'application/pdf' },
    ],
    versions: [
      {
        path: 'family/document/version',
        status: 'available',
        size: objectBody.length,
        sha256: null,
        mime: 'application/pdf',
      },
    ],
  };

  return {
    async readInventory() {
      return inventory;
    },
    async dumpDatabase(_ref: string, workDir: string) {
      writeDump(workDir, 'roles.sql', 'CREATE ROLE authenticated;\n');
      writeDump(
        workDir,
        'schema.sql',
        'CREATE TABLE public.families (id uuid);\nALTER TABLE public.families ENABLE ROW LEVEL SECURITY;\n',
      );
      writeDump(
        workDir,
        'app-data.sql',
        'COPY public.documents (id) FROM stdin;\ndoc\n\\.\nCOPY public.document_versions (id) FROM stdin;\nver\n\\.\n',
      );
      writeDump(
        workDir,
        'history-schema.sql',
        'CREATE TABLE supabase_migrations.schema_migrations;\n',
      );
      writeDump(
        workDir,
        'history-data.sql',
        'COPY supabase_migrations.schema_migrations (version) FROM stdin;\n20261218120000\n\\.\n',
      );
    },
    async dumpAuth(_ref: string, workDir: string) {
      writeDump(
        workDir,
        'auth-data.sql',
        'COPY auth.users (id) FROM stdin;\nuser\n\\.\nCOPY auth.mfa_factors (id) FROM stdin;\nfactor\n\\.\n',
      );
    },
    async dumpStorageMetadata(_ref: string, workDir: string) {
      writeDump(
        workDir,
        'storage-metadata.sql',
        'COPY storage.buckets (id) FROM stdin;\ndocuments\n\\.\nCOPY storage.objects (name) FROM stdin;\nfamily/document/version\n\\.\n',
      );
    },
    async readAuthCustomSql() {
      return 'CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION private.handle_new_auth_user();\n';
    },
    async copyStorageObjects(_ref: string, workDir: string) {
      const download = path.join(workDir, 'storage-download', 'documents', 'family', 'document');
      mkdirSync(download, { recursive: true });
      if (!options.missingObject) {
        writeFileSync(path.join(download, 'version'), objectBody);
      }
      if (options.extraObject) {
        writeFileSync(path.join(download, 'unexpected'), objectBody);
      }
      return path.join(workDir, 'storage-download');
    },
    listDownloadedObjects(downloadDir: string) {
      const files: { path: string; file: string }[] = [];
      const root = path.join(downloadDir, 'documents');
      const walk = (dir: string, prefix: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full, rel);
          else files.push({ path: rel, file: full });
        }
      };
      walk(root, '');
      return files;
    },
    async listRemoteStoragePaths() {
      return ['family/document/version'];
    },
  };
}

async function harness() {
  const primaryDir = tempDir('pokkisham-primary-');
  const secondaryDir = tempDir('pokkisham-secondary-');
  const keyDir = tempDir('pokkisham-key-');
  const keyFile = path.join(keyDir, 'development.agekey');
  generateKey(keyFile);
  return { primaryDir, secondaryDir, keyFile };
}

describe('backup target guard', () => {
  it('requires an explicit development target and refuses production', () => {
    expect(() => resolveBackupTarget(undefined, targets)).toThrow(/explicitly/);
    expect(() => resolveBackupTarget('production', targets)).toThrow(/development/);
    expect(resolveBackupTarget('development', targets)).toBe(DEVELOPMENT_PROJECT_REF);
  });

  it('refuses a development target that resolves to the production project', () => {
    expect(() =>
      resolveBackupTarget('development', {
        development: 'ccvjxewrqtdzeafyslqu',
        production: 'ccvjxewrqtdzeafyslqu',
      }),
    ).toThrow(/Tokyo development ref|same project/);
  });
});

describe('encrypted backup pipeline', () => {
  it('creates, encrypts, verifies and replicates a synthetic backup', async () => {
    const dirs = await harness();
    const meta = await createBackup({
      target: 'development',
      targets,
      ...dirs,
      allowSameDeviceSecondary: true,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T12:00:00Z'),
    });
    expect(meta.status).toBe('good');
    expect(meta.objectCount).toBe(1);
    const primary = backupPaths(dirs.primaryDir, meta.backupId);
    const secondary = backupPaths(dirs.secondaryDir, meta.backupId);
    expect(await sha256File(primary.archive)).toBe(meta.archiveSha256);
    expect(await sha256File(secondary.archive)).toBe(meta.archiveSha256);
    const manifest = await verifyEncryptedBackup({
      archive: primary.archive,
      keyFile: dirs.keyFile,
    });
    expect(manifest.counts.storageObjects).toBe(1);
    expect(readKnownGood(dirs.primaryDir)?.backupId).toBe(meta.backupId);
    expect(readFileSync(primary.archive).includes(Buffer.from('%PDF-synthetic-backup-test'))).toBe(
      false,
    );
  });

  it('recovers when the key file is copied to a new location', async () => {
    const dirs = await harness();
    const meta = await createBackup({
      target: 'development',
      targets,
      ...dirs,
      allowSameDeviceSecondary: true,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T12:05:00Z'),
    });
    const recovered = path.join(tempDir('pokkisham-recovered-key-'), 'recovered.agekey');
    copyFileSync(dirs.keyFile, recovered);
    chmodSync(recovered, 0o600);
    const manifest = await verifyEncryptedBackup({
      archive: backupPaths(dirs.primaryDir, meta.backupId).archive,
      keyFile: recovered,
    });
    expect(manifest.backupId).toBe(meta.backupId);
  });

  it('rejects the wrong encryption key and a corrupted archive', async () => {
    const dirs = await harness();
    const meta = await createBackup({
      target: 'development',
      targets,
      ...dirs,
      allowSameDeviceSecondary: true,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T12:10:00Z'),
    });
    const archive = backupPaths(dirs.primaryDir, meta.backupId).archive;
    const otherKey = path.join(tempDir('pokkisham-other-key-'), 'other.agekey');
    generateKey(otherKey);
    await expect(verifyEncryptedBackup({ archive, keyFile: otherKey })).rejects.toThrow(
      /Decryption failed/,
    );

    const corrupted = path.join(tempDir('pokkisham-corrupt-'), 'broken.tar.age');
    const bytes = readFileSync(archive);
    bytes[Math.min(32, bytes.length - 1)] ^= 0xff;
    writeFileSync(corrupted, bytes);
    await expect(
      verifyEncryptedBackup({ archive: corrupted, keyFile: dirs.keyFile }),
    ).rejects.toThrow(BackupError);
  });

  it('does not mark an interrupted backup as known-good', async () => {
    const dirs = await harness();
    await expect(
      createBackup({
        target: 'development',
        targets,
        ...dirs,
        allowSameDeviceSecondary: true,
        adapters: syntheticAdapters(),
        interruptAfter: 'database',
        now: () => new Date('2026-12-20T12:15:00Z'),
      }),
    ).rejects.toThrow(/interrupted/);
    expect(readKnownGood(dirs.primaryDir)).toBeNull();
  });

  it('fails when a Storage object is missing or unexpected', async () => {
    const missing = await harness();
    await expect(
      createBackup({
        target: 'development',
        targets,
        ...missing,
        allowSameDeviceSecondary: true,
        adapters: syntheticAdapters({ missingObject: true }),
        now: () => new Date('2026-12-20T12:20:00Z'),
      }),
    ).rejects.toThrow(/missing/);

    const extra = await harness();
    await expect(
      createBackup({
        target: 'development',
        targets,
        ...extra,
        allowSameDeviceSecondary: true,
        adapters: syntheticAdapters({ extraObject: true }),
        now: () => new Date('2026-12-20T12:25:00Z'),
      }),
    ).rejects.toThrow(/unexpected/);
  });
});

describe('rehearsal-only backup', () => {
  it('requires explicit confirmation and never marks an operational backup good', async () => {
    const dirs = await harness();
    const rehearsalDir = tempDir('pokkisham-rehearsal-');
    await expect(
      createRehearsalBackup({
        target: 'development',
        targets,
        rehearsalOnly: false,
        rehearsalDir,
        primaryDir: dirs.primaryDir,
        keyFile: dirs.keyFile,
        adapters: syntheticAdapters(),
      }),
    ).rejects.toThrow(/rehearsal-only/);

    const meta = await createRehearsalBackup({
      target: 'development',
      targets,
      rehearsalOnly: true,
      rehearsalDir,
      primaryDir: dirs.primaryDir,
      keyFile: dirs.keyFile,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T13:00:00Z'),
    });
    expect(meta.status).toBe('rehearsal-only');
    expect(meta.operational).toBe(false);
    expect(readKnownGood(dirs.primaryDir)).toBeNull();
    const manifest = await verifyEncryptedBackup({
      archive: meta.archive,
      keyFile: dirs.keyFile,
    });
    expect(manifest.purpose).toBe('rehearsal-only');
  });
});

describe('retention', () => {
  it('keeps the last known-good backup and promotes daily, weekly and monthly copies', () => {
    const backups = [];
    for (let day = 1; day <= 40; day++) {
      const createdAt = new Date(Date.UTC(2026, 0, day, 2, 0, 0)).toISOString();
      backups.push({
        id: `202601${String(day).padStart(2, '0')}T020000Z`,
        status: 'good',
        createdAt,
      });
    }
    const knownGoodId = backups[0].id;
    const decision = selectRetainedBackups(backups, knownGoodId);
    expect(decision.keep).toContain(knownGoodId);
    expect(decision.keep).toContain(backups[39].id);
    expect(decision.remove).not.toContain(knownGoodId);
    expect(decision.keep.length).toBeLessThan(backups.length);
  });
});

async function extractArchive(archive: string, keyFile: string) {
  const dir = tempDir('pokkisham-extract-');
  const tarFile = path.join(dir, 'backup.tar');
  const extracted = path.join(dir, 'extracted');
  mkdirSync(extracted, { mode: 0o700 });
  decryptFile(archive, tarFile, keyFile);
  extractTar(tarFile, extracted);
  return extracted;
}

describe('plaintext cleanup', () => {
  it('removes leftover working files after a successful backup and keeps the encrypted archive', async () => {
    const dirs = await harness();
    const meta = await createBackup({
      target: 'development',
      targets,
      ...dirs,
      allowSameDeviceSecondary: true,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T14:00:00Z'),
    });
    expect(existsSync(path.join(dirs.primaryDir, '.work'))).toBe(false);
    expect(existsSync(backupPaths(dirs.primaryDir, meta.backupId).archive)).toBe(true);
    expect(readKnownGood(dirs.primaryDir)?.backupId).toBe(meta.backupId);
  });

  it('removes plaintext after a failed or interrupted backup without marking it known-good', async () => {
    const dirs = await harness();
    await expect(
      createBackup({
        target: 'development',
        targets,
        ...dirs,
        allowSameDeviceSecondary: true,
        adapters: syntheticAdapters({ missingObject: true }),
        now: () => new Date('2026-12-20T14:05:00Z'),
      }),
    ).rejects.toThrow(/missing/);
    expect(existsSync(path.join(dirs.primaryDir, '.work'))).toBe(false);
    expect(readKnownGood(dirs.primaryDir)).toBeNull();

    await expect(
      createBackup({
        target: 'development',
        targets,
        ...dirs,
        allowSameDeviceSecondary: true,
        adapters: syntheticAdapters(),
        interruptAfter: 'encrypted',
        now: () => new Date('2026-12-20T14:06:00Z'),
      }),
    ).rejects.toThrow(/interrupted/);
    expect(existsSync(path.join(dirs.primaryDir, '.work'))).toBe(false);
    expect(existsSync(path.join(dirs.primaryDir, '.work', '20261220T140600Z.tar'))).toBe(false);
    expect(readKnownGood(dirs.primaryDir)).toBeNull();
  });

  it('sweeps abandoned work directories on the next run', async () => {
    const dirs = await harness();
    const abandoned = path.join(dirs.primaryDir, '.work', 'leftover');
    mkdirSync(abandoned, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(abandoned, 'auth-data.sql'), 'plaintext', { mode: 0o600 });
    writeFileSync(path.join(dirs.primaryDir, '.work', 'leftover.tar'), 'plaintext-tar', {
      mode: 0o600,
    });
    await createBackup({
      target: 'development',
      targets,
      ...dirs,
      allowSameDeviceSecondary: true,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T14:10:00Z'),
    });
    expect(existsSync(path.join(dirs.primaryDir, '.work'))).toBe(false);
  });

  it('does not mark a backup successful when plaintext cleanup fails', async () => {
    const dirs = await harness();
    await expect(
      createBackup({
        target: 'development',
        targets,
        ...dirs,
        allowSameDeviceSecondary: true,
        adapters: syntheticAdapters(),
        now: () => new Date('2026-12-20T14:15:00Z'),
        cleanup: (target: string) => {
          if (target.endsWith('.work')) {
            throw new BackupError(
              'Plaintext cleanup failed. The backup cannot be marked successful.',
            );
          }
          removePlaintext(target);
        },
      }),
    ).rejects.toThrow(/cleanup failed/);
    expect(readKnownGood(dirs.primaryDir)).toBeNull();
  });

  it('reports cleanup failure and can scrub tracked plaintext paths', () => {
    const parent = tempDir('pokkisham-cleanup-');
    const work = path.join(parent, '.work');
    mkdirSync(work, { mode: 0o700 });
    writeFileSync(path.join(work, 'auth-data.sql'), 'secret-dump', { mode: 0o600 });
    chmodSync(parent, 0o500);
    expect(() => removePlaintext(work)).toThrow(/cleanup failed/);
    chmodSync(parent, 0o700);
    trackPlaintext(work);
    expect(scrubTrackedPlaintext()).toEqual([]);
    expect(existsSync(work)).toBe(false);
    sweepAbandonedPlaintext({ workRoots: [path.join(parent, '.work')] });
  });

  it('cleans rehearsal working files and never writes operational known-good', async () => {
    const dirs = await harness();
    const rehearsalDir = tempDir('pokkisham-rehearsal-');
    await createRehearsalBackup({
      target: 'development',
      targets,
      rehearsalOnly: true,
      rehearsalDir,
      primaryDir: dirs.primaryDir,
      keyFile: dirs.keyFile,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T14:20:00Z'),
    });
    expect(existsSync(path.join(rehearsalDir, '.work'))).toBe(false);
    expect(readKnownGood(dirs.primaryDir)).toBeNull();
  });
});

describe('mandatory manifest verification', () => {
  async function extractedBackup() {
    const dirs = await harness();
    const meta = await createRehearsalBackup({
      target: 'development',
      targets,
      rehearsalOnly: true,
      rehearsalDir: tempDir('pokkisham-rehearsal-'),
      primaryDir: dirs.primaryDir,
      keyFile: dirs.keyFile,
      adapters: syntheticAdapters(),
      now: () => new Date('2026-12-20T15:00:00Z'),
    });
    return extractArchive(meta.archive, dirs.keyFile);
  }

  it('fails closed when the manifest is missing or malformed', async () => {
    const missing = tempDir('pokkisham-manifest-missing-');
    await expect(verifyManifest(missing)).rejects.toThrow(/missing/);

    const malformed = await extractedBackup();
    writeFileSync(path.join(malformed, 'manifest.json'), '{not-json', { mode: 0o600 });
    await expect(verifyManifest(malformed)).rejects.toThrow(/malformed/);
  });

  it('fails when a Storage object is missing, unexpected, the wrong size, or the wrong checksum', async () => {
    const missing = await extractedBackup();
    rmSync(path.join(missing, 'storage', 'documents', 'family', 'document', 'version'));
    await expect(verifyManifest(missing)).rejects.toThrow(/missing|count/);

    const unexpected = await extractedBackup();
    const extra = path.join(unexpected, 'storage', 'documents', 'family', 'document', 'extra');
    writeFileSync(extra, '%PDF-unexpected', { mode: 0o600 });
    await expect(verifyManifest(unexpected)).rejects.toThrow(/unexpected|count/);

    const sized = await extractedBackup();
    writeFileSync(
      path.join(sized, 'storage', 'documents', 'family', 'document', 'version'),
      '%PDF-synthetic-backup-test-changed',
      { mode: 0o600 },
    );
    await expect(verifyManifest(sized)).rejects.toThrow(/size|checksum/);

    const checksum = await extractedBackup();
    const manifestPath = path.join(checksum, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.objects[0].sha256 = 'a'.repeat(64);
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
    await expect(verifyManifest(checksum)).rejects.toThrow(/checksum/);
  });

  it('cannot skip Storage checksums when objects exist', () => {
    expect(() => requireManifestForStorage(undefined, 18)).toThrow(/manifest/);
    expect(() => requireManifestForStorage({ objects: [] }, 18)).toThrow(/lists none/);
    expect(() =>
      requireManifestForStorage(
        {
          counts: { storageObjects: 1 },
          objects: [{ path: 'family/document/version', size: 4, sha256: 'b'.repeat(64) }],
        },
        1,
      ),
    ).not.toThrow();
  });
});
