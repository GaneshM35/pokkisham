/**
 * Document-level description, tags and expiry/renewal dates
 * (migration 20261222100000). Version effective dates are not document expiry.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase, type TestUser } from './support/harness';
import { addUserToFamily, createFamily, systemRoleId } from './support/scenario';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
}, 120_000);

afterAll(() => db?.close());

let familyCounter = 0;

interface World {
  familyId: string;
  arjun: TestUser;
  priya: TestUser;
  meena: TestUser;
  kavin: TestUser;
  outsider: TestUser;
  members: { priya: string; kavin: string };
}

async function world(): Promise<World> {
  familyCounter += 1;
  const memberRole = await systemRoleId(db, 'member');
  const viewerRole = await systemRoleId(db, 'viewer');
  const arjun = await db.createUser({ name: 'Arjun' });
  const familyId = await createFamily(db, arjun, `Meta Family ${familyCounter}`, 'Arjun');
  const priya = await addUserToFamily(db, arjun, familyId, memberRole, 'Priya');
  const meena = await addUserToFamily(db, arjun, familyId, memberRole, 'Meena');
  const kavin = await addUserToFamily(db, arjun, familyId, viewerRole, 'Kavin');
  const outsider = await db.createUser({ name: 'Outsider' });
  await createFamily(db, outsider, `Other Meta ${familyCounter}`);
  return {
    familyId,
    arjun,
    priya: priya.user,
    meena: meena.user,
    kavin: kavin.user,
    outsider,
    members: { priya: priya.memberId, kavin: kavin.memberId },
  };
}

function createDocument(
  user: TestUser,
  familyId: string,
  options: { privacy?: string; title?: string } = {},
) {
  return db.as(user, (s) =>
    s.rpcValue<string>('create_document', {
      p_family_id: familyId,
      p_title: options.title ?? 'Health insurance policy',
      p_category: 'insurance',
      p_privacy: options.privacy ?? 'private',
      p_owner_member_ids: null,
    }),
  );
}

function setMetadata(
  user: TestUser,
  documentId: string,
  metadata: {
    description?: string | null;
    tags?: string[];
    expiresOn?: string | null;
    renewalOn?: string | null;
  } = {},
  options?: { aal?: 'aal1' | 'aal2' },
) {
  return db.as(
    user,
    (s) =>
      s.rpc('set_document_metadata', {
        p_document_id: documentId,
        p_description: metadata.description ?? null,
        p_tags: metadata.tags ?? [],
        p_expires_on: metadata.expiresOn ?? null,
        p_renewal_on: metadata.renewalOn ?? null,
      }),
    options,
  );
}

async function readMetadata(user: TestUser, documentId: string) {
  return db.as(user, (s) =>
    s.query<{
      description: string | null;
      tags: string[];
      expires_on: string | null;
      renewal_on: string | null;
    }>(
      `select description, tags, expires_on::text as expires_on, renewal_on::text as renewal_on
       from public.documents where id = $1`,
      [documentId],
    ),
  );
}

describe('document metadata defaults', () => {
  it('adds empty metadata to new documents and keeps existing create/update RPCs', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { title: 'Passport' });
    expect(await readMetadata(w.priya, doc)).toEqual([
      { description: null, tags: [], expires_on: null, renewal_on: null },
    ]);

    await db.as(w.priya, (s) =>
      s.rpc('update_document', {
        p_document_id: doc,
        p_title: 'Passport renewal',
        p_category: 'identity',
      }),
    );
    const [row] = await db.as(w.priya, (s) =>
      s.query<{ title: string; description: string | null }>(
        `select title, description from public.documents where id = $1`,
        [doc],
      ),
    );
    expect(row).toEqual({ title: 'Passport renewal', description: null });
  });

  it('does not treat version effective_to as document expiry', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    const [begun] = await db.as(w.priya, (s) =>
      s.rpc<{ version_id: string }>('begin_document_version', {
        p_document_id: doc,
        p_declared_mime_type: 'application/pdf',
        p_declared_size_bytes: 1000,
        p_original_filename: 'policy.pdf',
        p_version_label: '2026',
        p_effective_from: '2026-01-01',
        p_effective_to: '2026-12-31',
        p_make_current: true,
      }),
    );
    await db.asService((s) =>
      s.rpc('complete_document_version', {
        p_version_id: begun!.version_id,
        p_actor_user_id: w.priya.id,
        p_mime_type: 'application/pdf',
        p_size_bytes: 1000,
        p_sha256: 'a'.repeat(64),
      }),
    );

    const [row] = await db.root.query<{ expires_on: string | null; effective_to: string }>(
      `select d.expires_on::text as expires_on, v.effective_to::text as effective_to
       from public.documents d
       join public.document_versions v on v.id = d.current_version_id
       where d.id = $1`,
      [doc],
    );
    expect(row).toEqual({ expires_on: null, effective_to: '2026-12-31' });
  });
});

describe('authorized metadata access', () => {
  it('lets an editor set and read metadata on a document they manage', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setMetadata(w.priya, doc, {
      description: '  Family floater policy  ',
      tags: [' Insurance ', 'health'],
      expiresOn: '2027-03-31',
      renewalOn: '2027-03-01',
    });

    expect(await readMetadata(w.priya, doc)).toEqual([
      {
        description: 'Family floater policy',
        tags: ['Insurance', 'health'],
        expires_on: '2027-03-31',
        renewal_on: '2027-03-01',
      },
    ]);

    const audit = await db.root.query<{ action: string; metadata: unknown }>(
      `select action, metadata from public.audit_logs where target_id = $1 order by id`,
      [doc],
    );
    expect(audit.map((row) => row.action)).toContain('document.metadata_updated');
    expect(JSON.stringify(audit)).not.toMatch(/floater|Insurance|2027-03/);
  });

  it('lets a viewer read family metadata and refuses their writes', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
    await setMetadata(w.priya, doc, {
      description: 'Visible to the family',
      tags: ['tax'],
      expiresOn: '2028-01-15',
    });

    expect(await readMetadata(w.kavin, doc)).toEqual([
      {
        description: 'Visible to the family',
        tags: ['tax'],
        expires_on: '2028-01-15',
        renewal_on: null,
      },
    ]);
    await expect(setMetadata(w.kavin, doc, { description: 'Nope' })).rejects.toThrow(/Not allowed/);
  });

  it('lets an editor who is not the steward update family metadata', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
    await setMetadata(w.meena, doc, { description: 'Updated by editor', tags: ['editor'] });
    expect(await readMetadata(w.priya, doc)).toEqual([
      {
        description: 'Updated by editor',
        tags: ['editor'],
        expires_on: null,
        renewal_on: null,
      },
    ]);
  });
});

describe('unauthorized metadata access', () => {
  it('hides private metadata from the Family Admin, other members and outsiders', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { title: 'Priya passport' });
    await setMetadata(w.priya, doc, {
      description: 'SECRET-DESCRIPTION',
      tags: ['SECRET-TAG'],
      expiresOn: '2029-01-01',
      renewalOn: '2028-12-01',
    });

    for (const user of [w.arjun, w.meena, w.kavin, w.outsider]) {
      expect(await readMetadata(user, doc), user.email).toEqual([]);
      await expect(setMetadata(user, doc, { description: 'Hijack' }), user.email).rejects.toThrow(
        /Not allowed/,
      );
    }
  });

  it('hides shared-document metadata until a grant exists', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'shared' });
    await setMetadata(w.priya, doc, { description: 'Grant only', tags: ['shared'] });
    expect(await readMetadata(w.kavin, doc)).toEqual([]);

    await db.as(w.priya, (s) =>
      s.rpc('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.kavin,
        p_access_level: 'view',
      }),
    );
    expect(await readMetadata(w.kavin, doc)).toEqual([
      { description: 'Grant only', tags: ['shared'], expires_on: null, renewal_on: null },
    ]);
    await expect(setMetadata(w.kavin, doc, { description: 'Nope' })).rejects.toThrow(/Not allowed/);
  });

  it('refuses metadata writes on archived documents', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await db.as(w.priya, (s) => s.rpc('archive_document', { p_document_id: doc }));
    await expect(setMetadata(w.priya, doc, { description: 'After archive' })).rejects.toThrow(
      /Not allowed/,
    );
  });
});

describe('expiry and renewal validation', () => {
  it('accepts a renewal date on the expiry date and allows either date alone', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setMetadata(w.priya, doc, { expiresOn: '2027-06-01', renewalOn: '2027-06-01' });
    await setMetadata(w.priya, doc, { expiresOn: '2027-06-01' });
    await setMetadata(w.priya, doc, { renewalOn: '2027-05-01' });
    expect(await readMetadata(w.priya, doc)).toEqual([
      { description: null, tags: [], expires_on: null, renewal_on: '2027-05-01' },
    ]);
  });

  it('rejects a renewal date after expiry and dates outside 1900–2200', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await expect(
      setMetadata(w.priya, doc, { expiresOn: '2027-01-01', renewalOn: '2027-01-02' }),
    ).rejects.toThrow(/on or before the expiry/);
    await expect(setMetadata(w.priya, doc, { expiresOn: '1899-12-31' })).rejects.toThrow(
      /between 1900 and 2200/,
    );
    await expect(setMetadata(w.priya, doc, { renewalOn: '2201-01-01' })).rejects.toThrow(
      /between 1900 and 2200/,
    );
  });

  it('rejects oversized descriptions, too many tags, empty tags and duplicate tags', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await expect(setMetadata(w.priya, doc, { description: 'x'.repeat(2001) })).rejects.toThrow(
      /2000 characters/,
    );
    await expect(
      setMetadata(w.priya, doc, { tags: Array.from({ length: 13 }, (_, i) => `t${i}`) }),
    ).rejects.toThrow(/12 tags/);
    await expect(setMetadata(w.priya, doc, { tags: ['ok', '  '] })).rejects.toThrow(
      /1 to 32 characters/,
    );
    await expect(setMetadata(w.priya, doc, { tags: ['Tax', 'tax'] })).rejects.toThrow(/unique/);
    await expect(setMetadata(w.priya, doc, { tags: ['a'.repeat(33)] })).rejects.toThrow(
      /1 to 32 characters/,
    );
  });
});

describe('metadata MFA enforcement', () => {
  it('refuses metadata reads and writes without a protected session', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
    await setMetadata(w.priya, doc, { description: 'Secret notes', tags: ['private-note'] });

    const rows = await db.as(
      w.priya,
      (s) => s.query(`select description, tags from public.documents where id = $1`, [doc]),
      { aal: 'aal1' },
    );
    expect(rows).toEqual([]);
    await expect(
      setMetadata(w.priya, doc, { description: 'AAL1 write' }, { aal: 'aal1' }),
    ).rejects.toThrow(/authenticator/i);
  });

  it('does not accept a caller-supplied user identity', async () => {
    const args = await db.root.query<{ names: string[] }>(`
      select p.proargnames as names
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'set_document_metadata'
    `);
    expect(args[0]?.names).toEqual([
      'p_document_id',
      'p_description',
      'p_tags',
      'p_expires_on',
      'p_renewal_on',
    ]);
  });
});

describe('object path non-disclosure', () => {
  it('still hides storage paths from authenticated clients', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await expect(
      db.as(w.priya, (s) => s.query(`select object_path from public.document_versions`)),
    ).rejects.toThrow(/permission denied/i);
    const columns = await db.root.query(`
      select column_name from information_schema.column_privileges
      where grantee = 'authenticated' and table_name = 'document_versions'
        and column_name in ('object_path', 'upload_expires_at', 'declared_mime_type')
    `);
    expect(columns).toEqual([]);
    expect(doc).toBeTruthy();
  });
});
