/**
 * Private document storage and version history (migration 20261220090000).
 *
 * Files themselves are handled by the document-upload / document-url Edge
 * Functions; these tests cover every decision the database makes for them,
 * using the service role exactly as the functions do. All data is synthetic.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase, type TestUser } from './support/harness';
import {
  accept,
  addUserToFamily,
  createFamily,
  invite,
  memberIdOf,
  systemRoleId,
} from './support/scenario';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
}, 120_000);

afterAll(() => db?.close());

const SHA = 'a'.repeat(64);
const MB = 1024 * 1024;
let familyCounter = 0;

interface World {
  familyId: string;
  arjun: TestUser; // Family Admin
  priya: TestUser; // Member: creates and manages documents
  meena: TestUser; // Member: has edit, but is not the steward of Priya's documents
  kavin: TestUser; // Viewer
  outsider: TestUser; // Admin of another family
  outsiderFamilyId: string;
  members: { arjun: string; priya: string; meena: string; kavin: string; lakshmi: string };
  memberships: { kavin: string; meena: string };
}

async function world(): Promise<World> {
  familyCounter += 1;
  const memberRole = await systemRoleId(db, 'member');
  const viewerRole = await systemRoleId(db, 'viewer');
  const arjun = await db.createUser({ name: 'Arjun' });
  const familyId = await createFamily(db, arjun, `Docs Family ${familyCounter}`, 'Arjun');
  const priya = await addUserToFamily(db, arjun, familyId, memberRole, 'Priya');
  const meena = await addUserToFamily(db, arjun, familyId, memberRole, 'Meena');
  const kavin = await addUserToFamily(db, arjun, familyId, viewerRole, 'Kavin');
  const lakshmi = await db.as(arjun, (s) =>
    s.rpcValue<string>('add_family_member', {
      p_family_id: familyId,
      p_display_name: 'Lakshmi',
      p_relationship: 'Mother',
    }),
  );
  const outsider = await db.createUser({ name: 'Outsider' });
  const outsiderFamilyId = await createFamily(db, outsider, `Other Family ${familyCounter}`);
  return {
    familyId,
    arjun,
    priya: priya.user,
    meena: meena.user,
    kavin: kavin.user,
    outsider,
    outsiderFamilyId,
    members: {
      arjun: await memberIdOf(db, familyId, arjun),
      priya: priya.memberId,
      meena: meena.memberId,
      kavin: kavin.memberId,
      lakshmi,
    },
    memberships: { kavin: kavin.membershipId, meena: meena.membershipId },
  };
}

function createDocument(
  user: TestUser,
  familyId: string,
  options: { privacy?: string; owners?: string[]; title?: string; category?: string } = {},
) {
  return db.as(user, (s) =>
    s.rpcValue<string>('create_document', {
      p_family_id: familyId,
      p_title: options.title ?? 'Health insurance policy',
      p_category: options.category ?? 'insurance',
      p_privacy: options.privacy ?? 'private',
      p_owner_member_ids: options.owners ?? null,
    }),
  );
}

type Begun = {
  version_id: string;
  version_number: number;
  object_path: string;
};

function beginVersion(
  user: TestUser,
  documentId: string,
  options: {
    mime?: string;
    size?: number;
    filename?: string;
    label?: string;
    from?: string;
    to?: string;
    makeCurrent?: boolean;
  } = {},
): Promise<Begun> {
  return db
    .as(user, (s) =>
      s.rpc<Begun>('begin_document_version', {
        p_document_id: documentId,
        p_declared_mime_type: options.mime ?? 'application/pdf',
        p_declared_size_bytes: options.size ?? 1000,
        p_original_filename: options.filename ?? 'policy.pdf',
        p_version_label: options.label ?? null,
        p_effective_from: options.from ?? null,
        p_effective_to: options.to ?? null,
        p_make_current: options.makeCurrent ?? true,
      }),
    )
    .then((rows) => rows[0]!);
}

function complete(
  versionId: string,
  actor: TestUser,
  verified: { mime?: string; size?: number; sha?: string } = {},
) {
  return db.asService((s) =>
    s.rpcValue<number>('complete_document_version', {
      p_version_id: versionId,
      p_actor_user_id: actor.id,
      p_mime_type: verified.mime ?? 'application/pdf',
      p_size_bytes: verified.size ?? 1000,
      p_sha256: verified.sha ?? SHA,
    }),
  );
}

async function upload(
  user: TestUser,
  documentId: string,
  options: Parameters<typeof beginVersion>[2] = {},
): Promise<Begun> {
  const begun = await beginVersion(user, documentId, options);
  await complete(begun.version_id, user, { mime: options.mime, size: options.size });
  return begun;
}

const download = (user: TestUser, versionId: string) =>
  db.as(user, (s) =>
    s.rpcValue<string>('authorize_document_download', { p_version_id: versionId }),
  );

const visibleDocuments = (user: TestUser) =>
  db.as(user, (s) => s.query<{ id: string }>(`select id from public.documents`));

const visibleVersions = (user: TestUser, documentId: string) =>
  db.as(user, (s) =>
    s.query<{ version_number: number; status: string }>(
      `select version_number, status from public.document_versions
       where document_id = $1 order by version_number`,
      [documentId],
    ),
  );

async function currentVersion(documentId: string): Promise<number | null> {
  const [row] = await db.root.query<{ n: number | null }>(
    `select v.version_number as n from public.documents d
     left join public.document_versions v on v.id = d.current_version_id where d.id = $1`,
    [documentId],
  );
  return row!.n;
}

async function auditFor(documentId: string) {
  return db.root.query<{ action: string; metadata: Record<string, unknown> }>(
    `select action, metadata from public.audit_logs where target_id = $1 order by id`,
    [documentId],
  );
}

describe('document access', () => {
  let w: World;
  let privateDoc: string;
  let privateVersion: string;

  beforeAll(async () => {
    w = await world();
    privateDoc = await createDocument(w.priya, w.familyId, { title: 'Priya passport' });
    privateVersion = (await upload(w.priya, privateDoc)).version_id;
  });

  it('lets the creator see and download their private document', async () => {
    expect((await visibleDocuments(w.priya)).map((d) => d.id)).toContain(privateDoc);
    expect(await download(w.priya, privateVersion)).toBe(
      `${w.familyId}/${privateDoc}/${privateVersion}`,
    );
  });

  it('gives the Family Admin no access to a private document', async () => {
    expect(await visibleDocuments(w.arjun)).toEqual([]);
    expect(await visibleVersions(w.arjun, privateDoc)).toEqual([]);
    await expect(download(w.arjun, privateVersion)).rejects.toThrow(/Not allowed/);
    await expect(beginVersion(w.arjun, privateDoc)).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.arjun, (s) => s.rpc('archive_document', { p_document_id: privateDoc })),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.arjun, (s) =>
        s.rpc('set_document_privacy', { p_document_id: privateDoc, p_privacy: 'family' }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });

  it('gives other members and other families nothing', async () => {
    for (const user of [w.meena, w.kavin, w.outsider]) {
      expect(await visibleDocuments(user)).toEqual([]);
      await expect(download(user, privateVersion)).rejects.toThrow(/Not allowed/);
      await expect(beginVersion(user, privateDoc)).rejects.toThrow(/Not allowed/);
    }
  });

  it('refuses documents in a family you are not in, or owned by people from another family', async () => {
    await expect(createDocument(w.outsider, w.familyId)).rejects.toThrow(/Not allowed/);
    const outsiderMember = await memberIdOf(db, w.outsiderFamilyId, w.outsider);
    await expect(
      createDocument(w.priya, w.familyId, { owners: [w.members.priya, outsiderMember] }),
    ).rejects.toThrow(/Not allowed/);
  });

  it('requires the create permission to add documents', async () => {
    await expect(createDocument(w.kavin, w.familyId)).rejects.toThrow(/Not allowed/);
  });

  it('shows family documents to members with view, but only editors can add versions', async () => {
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
    const v1 = await upload(w.priya, doc);
    expect((await visibleDocuments(w.kavin)).map((d) => d.id)).toContain(doc);
    expect(await download(w.kavin, v1.version_id)).toBeTruthy();
    await expect(beginVersion(w.kavin, doc)).rejects.toThrow(/Not allowed/);
    await expect(beginVersion(w.meena, doc)).resolves.toBeTruthy();
  });

  it('shows admin_only documents to the admin only because the owner chose it', async () => {
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'admin_only' });
    const v1 = await upload(w.priya, doc);
    expect(await download(w.arjun, v1.version_id)).toBeTruthy();
    await expect(download(w.kavin, v1.version_id)).rejects.toThrow(/Not allowed/);
  });

  it('gives an explicitly shared member access to that document only, until the grant is revoked', async () => {
    const shared = await createDocument(w.priya, w.familyId, { privacy: 'shared' });
    const other = await createDocument(w.priya, w.familyId, { privacy: 'shared' });
    const v1 = await upload(w.priya, shared);
    const otherV1 = await upload(w.priya, other);
    const [grant] = await db.root.query<{ id: string }>(
      `insert into public.record_access_grants (family_id, record_type, record_id, grantee_member_id)
       values ($1, 'document', $2, $3) returning id`,
      [w.familyId, shared, w.members.kavin],
    );
    expect(await download(w.kavin, v1.version_id)).toBeTruthy();
    await expect(download(w.kavin, otherV1.version_id)).rejects.toThrow(/Not allowed/);

    await db.root.query(`update public.record_access_grants set revoked_at = now() where id = $1`, [
      grant!.id,
    ]);
    await expect(download(w.kavin, v1.version_id)).rejects.toThrow(/Not allowed/);
  });

  it('refuses sharing grants that point at another family’s document or at nothing', async () => {
    const outsiderDoc = await createDocument(w.outsider, w.outsiderFamilyId);
    await expect(
      db.root.query(
        `insert into public.record_access_grants (family_id, record_type, record_id, grantee_member_id)
         values ($1, 'document', $2, $3)`,
        [w.familyId, outsiderDoc, w.members.kavin],
      ),
    ).rejects.toThrow(/same family/);
    await expect(
      db.root.query(
        `insert into public.record_access_grants (family_id, record_type, record_id, grantee_member_id)
         values ($1, 'document', gen_random_uuid(), $2)`,
        [w.familyId, w.members.kavin],
      ),
    ).rejects.toThrow(/same family/);
  });

  it('never lets clients touch storage objects directly, whatever path they know', async () => {
    const path = `${w.familyId}/${privateDoc}/${privateVersion}`;
    await db.root.query(
      `insert into storage.objects (bucket_id, name, metadata) values ('documents', $1, '{}')`,
      [path],
    );
    for (const user of [w.priya, w.arjun, w.outsider]) {
      const rows = await db.as(user, (s) => s.query(`select name from storage.objects`));
      expect(rows).toEqual([]);
      await expect(
        db.as(user, (s) =>
          s.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [
            `${path}-copy`,
          ]),
        ),
      ).rejects.toThrow(/row-level security/);
      const deleted = await db.as(user, (s) =>
        s.query(`delete from storage.objects where name = $1 returning name`, [path]),
      );
      expect(deleted).toEqual([]);
    }
    const [left] = await db.root.query<{ n: number }>(
      `select count(*)::int as n from storage.objects where name = $1`,
      [path],
    );
    expect(left!.n).toBe(1);
  });

  it('denies clients any direct write to document tables', async () => {
    await expect(
      db.as(w.priya, (s) => s.query(`update public.documents set privacy = 'family'`)),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(w.priya, (s) =>
        s.query(
          `insert into public.document_owners (document_id, family_id, member_id)
                 values ($1, $2, $3)`,
          [privateDoc, w.familyId, w.members.kavin],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(w.priya, (s) => s.query(`update public.document_versions set status = 'available'`)),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('document version history', () => {
  let w: World;
  let doc: string;

  beforeAll(async () => {
    w = await world();
    doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
  });

  it('keeps the old policy when a renewal is uploaded, and makes the renewal current', async () => {
    const v1 = await upload(w.priya, doc, {
      label: '2025–26',
      from: '2025-04-01',
      to: '2026-03-31',
    });
    const v2 = await upload(w.meena, doc, {
      label: '2026–27 renewal',
      from: '2026-04-01',
      to: '2027-03-31',
    });
    expect([v1.version_number, v2.version_number]).toEqual([1, 2]);
    expect(await currentVersion(doc)).toBe(2);
    expect(await visibleVersions(w.kavin, doc)).toEqual([
      { version_number: 1, status: 'available' },
      { version_number: 2, status: 'available' },
    ]);
    expect(await download(w.kavin, v1.version_id)).toBe(`${w.familyId}/${doc}/${v1.version_id}`);

    const added = (await auditFor(doc)).filter((a) => a.action === 'document.version_added');
    expect(added.map((a) => a.metadata)).toEqual([
      { version: 1, made_current: true, replaced_version: null },
      { version: 2, made_current: true, replaced_version: 1 },
    ]);
  });

  it('can add an older version without making it current, then switch back with an audit entry', async () => {
    const old = await upload(w.priya, doc, { label: '2024–25', makeCurrent: false });
    expect(old.version_number).toBe(3);
    expect(await currentVersion(doc)).toBe(2);

    const [v1] = await db.root.query<{ id: string }>(
      `select id from public.document_versions where document_id = $1 and version_number = 1`,
      [doc],
    );
    await db.as(w.meena, (s) =>
      s.rpc('set_current_document_version', { p_document_id: doc, p_version_id: v1!.id }),
    );
    expect(await currentVersion(doc)).toBe(1);
    expect((await auditFor(doc)).at(-1)).toEqual({
      action: 'document.current_version_changed',
      metadata: { from_version: 2, to_version: 1 },
    });
    await expect(
      db.as(w.kavin, (s) =>
        s.rpc('set_current_document_version', { p_document_id: doc, p_version_id: old.version_id }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });

  it('never changes or deletes a finished version, a document or its owners', async () => {
    await expect(
      db.root.query(`update public.document_versions set sha256 = $2 where document_id = $1`, [
        doc,
        'b'.repeat(64),
      ]),
    ).rejects.toThrow(/cannot change/);
    await expect(
      db.root.query(`delete from public.document_versions where document_id = $1`, [doc]),
    ).rejects.toThrow(/kept permanently/);
    await expect(
      db.root.query(`delete from public.documents where id = $1`, [doc]),
    ).rejects.toThrow(/never deleted/);
    await expect(
      db.root.query(`delete from public.document_owners where document_id = $1`, [doc]),
    ).rejects.toThrow(/cannot be changed/);
  });

  it('clears the creator and uploader when that login is deleted, and keeps the file', async () => {
    const owner = await db.createUser({ name: 'Temp owner' });
    const familyId = await createFamily(db, owner, `Delete Login ${familyCounter + 1}`, 'Temp');
    const docId = await createDocument(owner, familyId);
    const version = await upload(owner, docId);

    await db.root.query(`delete from auth.users where id = $1`, [owner.id]);

    const [kept] = await db.root.query<{
      created_by_user_id: string | null;
      uploaded_by_user_id: string | null;
      status: string;
    }>(
      `select d.created_by_user_id, v.uploaded_by_user_id, v.status
       from public.documents d join public.document_versions v on v.document_id = d.id
       where d.id = $1 and v.id = $2`,
      [docId, version.version_id],
    );
    expect(kept).toEqual({
      created_by_user_id: null,
      uploaded_by_user_id: null,
      status: 'available',
    });

    const other = await db.createUser({ name: 'Other login' });
    await expect(
      db.root.query(`update public.documents set created_by_user_id = $2 where id = $1`, [
        docId,
        other.id,
      ]),
    ).rejects.toThrow(/identity cannot change/);
  });

  it('only lets a verified version of the same document become current', async () => {
    const pending = await beginVersion(w.priya, doc);
    await expect(
      db.root.query(`update public.documents set current_version_id = $2 where id = $1`, [
        doc,
        pending.version_id,
      ]),
    ).rejects.toThrow(/verified version/);
    const other = await createDocument(w.priya, w.familyId);
    const otherV = await upload(w.priya, other);
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('set_current_document_version', {
          p_document_id: doc,
          p_version_id: otherV.version_id,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });
});

describe('uploads', () => {
  let w: World;
  let doc: string;

  beforeAll(async () => {
    w = await world();
    doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
  });

  it('accepts only PDF, JPEG, PNG and HEIC files up to 20 MB', async () => {
    await expect(beginVersion(w.priya, doc, { mime: 'text/html' })).rejects.toThrow(/PDF, JPEG/);
    await expect(beginVersion(w.priya, doc, { mime: 'image/svg+xml' })).rejects.toThrow(
      /PDF, JPEG/,
    );
    await expect(beginVersion(w.priya, doc, { size: 20 * MB + 1 })).rejects.toThrow(/20 MB/);
    await expect(beginVersion(w.priya, doc, { size: 0 })).rejects.toThrow(/20 MB/);
    await expect(
      beginVersion(w.priya, doc, { from: '2026-04-01', to: '2026-03-31' }),
    ).rejects.toThrow(/end date/);
  });

  it('stores a server-built path and a sanitised file name', async () => {
    const begun = await beginVersion(w.priya, doc, { filename: '..\\..\\etc/passwd\u0007\t.pdf' });
    expect(begun.object_path).toBe(`${w.familyId}/${doc}/${begun.version_id}`);
    const [row] = await db.root.query<{ original_filename: string }>(
      `select original_filename from public.document_versions where id = $1`,
      [begun.version_id],
    );
    expect([...row!.original_filename].some((ch) => ch === '/' || ch === '\\' || ch < ' ')).toBe(
      false,
    );
  });

  it('shows a pending upload only to its uploader', async () => {
    const pendingDoc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
    await beginVersion(w.priya, pendingDoc);
    expect(await visibleVersions(w.priya, pendingDoc)).toEqual([
      { version_number: 1, status: 'pending' },
    ]);
    expect(await visibleVersions(w.kavin, pendingDoc)).toEqual([]);
  });

  it('limits uploads in progress per document', async () => {
    const busy = await createDocument(w.priya, w.familyId);
    for (let i = 0; i < 3; i++) await beginVersion(w.priya, busy);
    await expect(beginVersion(w.priya, busy)).rejects.toThrow(/already in progress/);
  });

  it('lets the uploader preflight a pending finish only with a protected session and edit rights', async () => {
    const local = await world();
    const pendingDoc = await createDocument(local.priya, local.familyId);
    const begun = await beginVersion(local.priya, pendingDoc);

    const [allowed] = await db.as(local.priya, (s) =>
      s.rpc<{ object_path: string }>('authorize_document_upload_finish', {
        p_version_id: begun.version_id,
      }),
    );
    expect(allowed?.object_path).toBe(begun.object_path);

    await expect(
      db.as(
        local.priya,
        (s) => s.rpc('authorize_document_upload_finish', { p_version_id: begun.version_id }),
        { aal: 'aal1' },
      ),
    ).rejects.toThrow(/authenticator/i);

    await expect(
      db.as(local.meena, (s) =>
        s.rpc('authorize_document_upload_finish', { p_version_id: begun.version_id }),
      ),
    ).rejects.toThrow(/Not allowed/);

    await db.root.query(`delete from auth.mfa_factors where user_id = $1`, [local.priya.id]);
    try {
      await expect(
        db.as(local.priya, (s) =>
          s.rpc('authorize_document_upload_finish', { p_version_id: begun.version_id }),
        ),
      ).rejects.toThrow(/authenticator/i);
    } finally {
      await db.root.query(
        `insert into auth.mfa_factors (user_id, friendly_name, factor_type, status)
         values ($1, 'Test authenticator', 'totp', 'verified')`,
        [local.priya.id],
      );
    }
  });

  it('refuses the finish preflight after the uploader loses edit access', async () => {
    const local = await world();
    const pendingDoc = await createDocument(local.meena, local.familyId);
    const begun = await beginVersion(local.meena, pendingDoc);
    await db.as(local.arjun, (s) =>
      s.rpc('revoke_membership', { p_membership_id: local.memberships.meena }),
    );
    await expect(
      db.as(local.meena, (s) =>
        s.rpc('authorize_document_upload_finish', { p_version_id: begun.version_id }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });

  it('refuses the finish preflight for an expired upload', async () => {
    const pendingDoc = await createDocument(w.priya, w.familyId);
    const begun = await beginVersion(w.priya, pendingDoc);
    await db.root.query(
      `update public.document_versions set upload_expires_at = now() - interval '1 second' where id = $1`,
      [begun.version_id],
    );
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('authorize_document_upload_finish', { p_version_id: begun.version_id }),
      ),
    ).rejects.toThrow(/expired/);
  });

  it('lets only the service role read a pending upload, including its storage path', async () => {
    const pendingDoc = await createDocument(w.priya, w.familyId);
    const begun = await beginVersion(w.priya, pendingDoc);
    await expect(
      db.as(w.priya, (s) => s.rpc('pending_document_upload', { p_version_id: begun.version_id })),
    ).rejects.toThrow(/permission denied/);
    const [row] = await db.asService((s) =>
      s.rpc<{ object_path: string; status: string; uploaded_by_user_id: string }>(
        'pending_document_upload',
        { p_version_id: begun.version_id },
      ),
    );
    expect(row).toMatchObject({
      object_path: begun.object_path,
      status: 'pending',
      uploaded_by_user_id: w.priya.id,
    });
  });

  it('lets only the service role complete an upload, and only for its uploader', async () => {
    const begun = await beginVersion(w.priya, doc);
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('complete_document_version', {
          p_version_id: begun.version_id,
          p_actor_user_id: w.priya.id,
          p_mime_type: 'application/pdf',
          p_size_bytes: 1000,
          p_sha256: SHA,
        }),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(complete(begun.version_id, w.meena)).rejects.toThrow(/Not allowed/);
    await expect(complete(begun.version_id, w.priya)).resolves.toBeGreaterThan(0);
    await expect(complete(begun.version_id, w.priya)).rejects.toThrow(/Not allowed/);
  });

  it('refuses a stored file whose real size or type differs from what was declared', async () => {
    const begun = await beginVersion(w.priya, doc, { mime: 'application/pdf', size: 1000 });
    await expect(complete(begun.version_id, w.priya, { size: 999 })).rejects.toThrow(/Not allowed/);
    await expect(complete(begun.version_id, w.priya, { mime: 'image/png' })).rejects.toThrow(
      /Not allowed/,
    );
    await expect(complete(begun.version_id, w.priya, { sha: 'not-a-hash' })).rejects.toThrow(
      /Not allowed/,
    );
    const heic = await beginVersion(w.priya, doc, { mime: 'image/heic' });
    await expect(
      complete(heic.version_id, w.priya, { mime: 'image/heif' }),
    ).resolves.toBeGreaterThan(0);
  });

  it('refuses to complete an expired upload', async () => {
    const begun = await beginVersion(w.priya, doc);
    await db.root.query(
      `update public.document_versions set upload_expires_at = now() - interval '1 second' where id = $1`,
      [begun.version_id],
    );
    await expect(complete(begun.version_id, w.priya)).rejects.toThrow(/expired/);
  });

  it('refuses to complete an upload once the uploader has lost access', async () => {
    const begun = await beginVersion(w.meena, doc);
    await db.as(w.arjun, (s) =>
      s.rpc('revoke_membership', { p_membership_id: w.memberships.meena }),
    );
    await expect(complete(begun.version_id, w.meena)).rejects.toThrow(/Not allowed/);
  });

  it('records rejected uploads, which can never be downloaded', async () => {
    const doc = await createDocument(w.priya, w.familyId);
    const begun = await beginVersion(w.priya, doc);
    await db.asService((s) =>
      s.rpc('reject_document_version', {
        p_version_id: begun.version_id,
        p_actor_user_id: w.priya.id,
        p_reason: 'type_mismatch',
      }),
    );
    await expect(download(w.priya, begun.version_id)).rejects.toThrow(/Not allowed/);
    expect((await auditFor(doc)).at(-1)).toEqual({
      action: 'document.version_rejected',
      metadata: { version: begun.version_number, reason: 'type_mismatch' },
    });
  });
});

describe('revocation, archiving and stewardship', () => {
  it('removes a member’s access immediately and keeps every document and version', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
    const v1 = await upload(w.priya, doc);
    expect(await download(w.kavin, v1.version_id)).toBeTruthy();

    await db.as(w.arjun, (s) =>
      s.rpc('revoke_membership', { p_membership_id: w.memberships.kavin }),
    );
    await expect(download(w.kavin, v1.version_id)).rejects.toThrow(/Not allowed/);
    expect(await visibleDocuments(w.kavin)).toEqual([]);
    const [kept] = await db.root.query<{ n: number }>(
      `select count(*)::int as n from public.document_versions where document_id = $1`,
      [doc],
    );
    expect(kept!.n).toBe(1);
  });

  it('keeps a document and its history when its manager loses access', async () => {
    const w = await world();
    const doc = await createDocument(w.meena, w.familyId, { privacy: 'family' });
    const v1 = await upload(w.meena, doc);
    await db.as(w.arjun, (s) =>
      s.rpc('revoke_membership', { p_membership_id: w.memberships.meena }),
    );
    await expect(download(w.meena, v1.version_id)).rejects.toThrow(/Not allowed/);
    expect(await download(w.kavin, v1.version_id)).toBeTruthy();
  });

  it('lets only the steward change privacy or archive; archiving hides the document from everyone else', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, { privacy: 'family' });
    const v1 = await upload(w.priya, doc);

    await db.as(w.meena, (s) =>
      s.rpc('update_document', { p_document_id: doc, p_title: 'Renamed', p_category: 'insurance' }),
    );
    for (const user of [w.meena, w.arjun, w.kavin]) {
      await expect(
        db.as(user, (s) =>
          s.rpc('set_document_privacy', { p_document_id: doc, p_privacy: 'private' }),
        ),
      ).rejects.toThrow(/Not allowed/);
      await expect(
        db.as(user, (s) => s.rpc('archive_document', { p_document_id: doc })),
      ).rejects.toThrow(/Not allowed/);
    }

    await db.as(w.priya, (s) => s.rpc('archive_document', { p_document_id: doc }));
    expect(await visibleDocuments(w.kavin)).toEqual([]);
    await expect(download(w.kavin, v1.version_id)).rejects.toThrow(/Not allowed/);
    await expect(beginVersion(w.meena, doc)).rejects.toThrow(/Not allowed/);
    expect(await download(w.priya, v1.version_id)).toBeTruthy();
    expect((await auditFor(doc)).map((a) => a.action)).toContain('document.archived');
  });

  it('withholds a newly linked owner’s access until the manager confirms it', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, {
      title: 'Lakshmi Aadhaar',
      category: 'identity',
      owners: [w.members.lakshmi],
    });
    const v1 = await upload(w.priya, doc);

    const lakshmi = await db.createUser({ name: 'Lakshmi' });
    const viewerRole = await systemRoleId(db, 'viewer');
    const { token } = await invite(db, w.arjun, w.familyId, lakshmi.email, viewerRole, {
      memberId: w.members.lakshmi,
    });
    await accept(db, lakshmi, token);

    await expect(download(lakshmi, v1.version_id)).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(lakshmi, (s) =>
        s.rpc('set_document_privacy', { p_document_id: doc, p_privacy: 'family' }),
      ),
    ).rejects.toThrow(/Not allowed/);

    await db.as(w.priya, (s) =>
      s.rpc('confirm_owner_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_member_id: w.members.lakshmi,
      }),
    );
    expect(await download(lakshmi, v1.version_id)).toBeTruthy();
    await db.as(lakshmi, (s) =>
      s.rpc('set_document_privacy', { p_document_id: doc, p_privacy: 'family' }),
    );
  });
});

describe('document audit entries', () => {
  it('record IDs, versions and reasons only — never titles, file names or categories', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, {
      title: 'SECRET-TITLE',
      category: 'identity',
      privacy: 'family',
    });
    const v1 = await upload(w.priya, doc, { filename: 'SECRET-FILE.pdf', label: 'SECRET-LABEL' });
    await download(w.kavin, v1.version_id);

    const rows = await auditFor(doc);
    expect(rows.map((r) => r.action)).toEqual([
      'document.created',
      'document.version_added',
      'document.downloaded',
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/SECRET|identity|passport|\.pdf/);
  });
});
