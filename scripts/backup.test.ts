import {
  chmodSync,
  copyFileSync,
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
import { generateKey } from './backup/crypto.mjs';
import { BackupError } from './backup/errors.mjs';
import { sha256File } from './backup/hash.mjs';
import { createBackup, verifyEncryptedBackup } from './backup/pipeline.mjs';
import { createRehearsalBackup } from './backup/rehearsal.mjs';
import { selectRetainedBackups } from './backup/retention.mjs';
import { backupPaths, readKnownGood } from './backup/store.mjs';
import { resolveBackupTarget } from './backup/target.mjs';
import { DEVELOPMENT_PROJECT_REF } from './backup/constants.mjs';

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
