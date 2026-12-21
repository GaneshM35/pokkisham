/**
 * Phase 3: sharing grants, steward-only ownership changes, and audit.
 * All data is synthetic. Grants are created only through the audited RPCs.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase, type TestUser } from './support/harness';
import { addUserToFamily, createFamily, memberIdOf, systemRoleId } from './support/scenario';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
}, 120_000);

afterAll(() => db?.close());

interface World {
  familyId: string;
  outsiderFamilyId: string;
  arjun: TestUser;
  priya: TestUser;
  meena: TestUser;
  kavin: TestUser;
  outsider: TestUser;
  members: { arjun: string; priya: string; meena: string; kavin: string; outsider: string };
}

async function world(): Promise<World> {
  const memberRole = await systemRoleId(db, 'member');
  const viewerRole = await systemRoleId(db, 'viewer');
  const arjun = await db.createUser({ name: 'Arjun' });
  const familyId = await createFamily(db, arjun, 'Grant Family', 'Arjun');
  const priya = await addUserToFamily(db, arjun, familyId, memberRole, 'Priya');
  const meena = await addUserToFamily(db, arjun, familyId, memberRole, 'Meena');
  const kavin = await addUserToFamily(db, arjun, familyId, viewerRole, 'Kavin');
  const outsider = await db.createUser({ name: 'Outsider' });
  const outsiderFamilyId = await createFamily(db, outsider, 'Other Grant Family');
  return {
    familyId,
    outsiderFamilyId,
    arjun,
    priya: priya.user,
    meena: meena.user,
    kavin: kavin.user,
    outsider,
    members: {
      arjun: await memberIdOf(db, familyId, arjun),
      priya: priya.memberId,
      meena: meena.memberId,
      kavin: kavin.memberId,
      outsider: await memberIdOf(db, outsiderFamilyId, outsider),
    },
  };
}

function createDocument(user: TestUser, familyId: string, privacy = 'shared') {
  return db.as(user, (s) =>
    s.rpcValue<string>('create_document', {
      p_family_id: familyId,
      p_title: 'Shared policy',
      p_category: 'insurance',
      p_privacy: privacy,
    }),
  );
}

const visible = (user: TestUser, documentId: string) =>
  db.as(user, (s) => s.query(`select id from public.documents where id = $1`, [documentId]));

describe('record access grants', () => {
  it('lets a steward grant and revoke access, and the change takes effect immediately', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    expect(await visible(w.kavin, doc)).toEqual([]);

    const grantId = await db.as(w.priya, (s) =>
      s.rpcValue<string>('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.kavin,
        p_access_level: 'view',
      }),
    );
    expect(await visible(w.kavin, doc)).toEqual([{ id: doc }]);

    const stewardSees = await db.as(w.priya, (s) =>
      s.query(`select id from public.record_access_grants where id = $1`, [grantId]),
    );
    expect(stewardSees).toEqual([{ id: grantId }]);
    const adminSees = await db.as(w.arjun, (s) =>
      s.query(`select id from public.record_access_grants where record_id = $1`, [doc]),
    );
    expect(adminSees).toEqual([]);

    await db.as(w.priya, (s) => s.rpc('revoke_record_access', { p_grant_id: grantId }));
    expect(await visible(w.kavin, doc)).toEqual([]);
  });

  it('does not let an editor, a viewer, or a Family Admin grant access', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, 'family');
    await db.as(w.priya, (s) =>
      s.rpc('set_document_privacy', { p_document_id: doc, p_privacy: 'shared' }),
    );
    const grantId = await db.as(w.priya, (s) =>
      s.rpcValue<string>('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.meena,
        p_access_level: 'edit',
      }),
    );

    for (const actor of [w.meena, w.kavin, w.arjun, w.outsider]) {
      await expect(
        db.as(actor, (s) =>
          s.rpc('grant_record_access', {
            p_record_type: 'document',
            p_record_id: doc,
            p_grantee_member_id: w.members.kavin,
            p_access_level: 'view',
          }),
        ),
      ).rejects.toThrow(/Not allowed/);
    }

    await expect(
      db.as(w.meena, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.meena,
          p_access_level: 'edit',
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.priya,
          p_access_level: 'edit',
        }),
      ),
    ).rejects.toThrow(/Not allowed/);

    expect(grantId).toBeTruthy();
    expect(await visible(w.meena, doc)).toEqual([{ id: doc }]);
  });

  it('refuses grants across families and direct client writes', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.outsider,
          p_access_level: 'view',
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.outsider, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.outsider,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.priya, (s) =>
        s.query(
          `insert into public.record_access_grants
             (family_id, record_type, record_id, grantee_member_id)
           values ($1, 'document', $2, $3)`,
          [w.familyId, doc, w.members.kavin],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('gives a Family Admin no access to a private record', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, 'private');
    expect(await visible(w.arjun, doc)).toEqual([]);
    await expect(
      db.as(w.arjun, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.kavin,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });

  it('audits grant and revoke with identifiers only', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    const grantId = await db.as(w.priya, (s) =>
      s.rpcValue<string>('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.kavin,
      }),
    );
    await db.as(w.priya, (s) => s.rpc('revoke_record_access', { p_grant_id: grantId }));
    const log = await db.root.query<{ action: string; metadata: Record<string, unknown> }>(
      `select action, metadata from public.audit_logs
       where target_id = $1 and action like 'record_access.%' order by id`,
      [doc],
    );
    expect(log).toEqual([
      {
        action: 'record_access.granted',
        metadata: { grantee_member_id: w.members.kavin, access_level: 'view' },
      },
      { action: 'record_access.revoked', metadata: { grantee_member_id: w.members.kavin } },
    ]);
    expect(JSON.stringify(log)).not.toContain('Shared policy');
  });

  it('grants only to currently active same-family members', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    const grantId = await db.as(w.priya, (s) =>
      s.rpcValue<string>('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.kavin,
        p_access_level: 'view',
      }),
    );
    expect(grantId).toBeTruthy();
    expect(await visible(w.kavin, doc)).toEqual([{ id: doc }]);

    const loginless = await db.as(w.arjun, (s) =>
      s.rpcValue<string>('add_family_member', {
        p_family_id: w.familyId,
        p_display_name: 'Baby',
      }),
    );
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: loginless,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);

    const membership = (
      await db.root.query<{ id: string }>(
        `select id from family_memberships
          where user_id = $1 and family_id = $2 and status = 'active'`,
        [w.kavin.id, w.familyId],
      )
    )[0]!.id;
    await db.as(w.arjun, (s) => s.rpc('revoke_membership', { p_membership_id: membership }));
    expect(await visible(w.kavin, doc)).toEqual([]);
    const leftover = await db.root.query<{ revoked: boolean }>(
      `select revoked_at is not null as revoked from public.record_access_grants where id = $1`,
      [grantId],
    );
    expect(leftover).toEqual([{ revoked: true }]);

    await expect(
      db.as(w.priya, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.kavin,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.outsider,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });

  it('refuses grant and revoke without a protected session', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await expect(
      db.as(
        w.priya,
        (s) =>
          s.rpc('grant_record_access', {
            p_record_type: 'document',
            p_record_id: doc,
            p_grantee_member_id: w.members.kavin,
          }),
        { aal: 'aal1' },
      ),
    ).rejects.toThrow(/authenticator/i);

    const grantId = await db.as(w.priya, (s) =>
      s.rpcValue<string>('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.kavin,
      }),
    );
    await expect(
      db.as(w.priya, (s) => s.rpc('revoke_record_access', { p_grant_id: grantId }), {
        aal: 'aal1',
      }),
    ).rejects.toThrow(/authenticator/i);
    await db.as(w.priya, (s) => s.rpc('revoke_record_access', { p_grant_id: grantId }));
    expect(await visible(w.kavin, doc)).toEqual([]);
  });
});

describe('document owners and manager', () => {
  it('lets only the steward change owners, keeps the old row, and leaves versions alone', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, 'private');
    const [version] = await db.as(w.priya, (s) =>
      s.rpc<{ version_id: string; version_number: number }>('begin_document_version', {
        p_document_id: doc,
        p_declared_mime_type: 'application/pdf',
        p_declared_size_bytes: 12,
        p_original_filename: 'policy.pdf',
      }),
    );

    await expect(
      db.as(w.meena, (s) =>
        s.rpc('set_document_owners', {
          p_document_id: doc,
          p_owner_member_ids: [w.members.meena],
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.arjun, (s) =>
        s.rpc('set_document_manager', { p_document_id: doc, p_member_id: w.members.arjun }),
      ),
    ).rejects.toThrow(/Not allowed/);

    await db.as(w.priya, (s) =>
      s.rpc('set_document_owners', {
        p_document_id: doc,
        p_owner_member_ids: [w.members.meena],
      }),
    );
    const owners = await db.root.query<{ member_id: string; ended: boolean }>(
      `select member_id, ended_at is not null as ended
       from public.document_owners where document_id = $1 order by created_at, member_id`,
      [doc],
    );
    expect(owners).toEqual(
      expect.arrayContaining([
        { member_id: w.members.priya, ended: true },
        { member_id: w.members.meena, ended: false },
      ]),
    );
    const current = await db.as(w.priya, (s) =>
      s.query(`select member_id from public.document_owners where document_id = $1`, [doc]),
    );
    expect(current).toEqual([{ member_id: w.members.meena }]);

    const [kept] = await db.root.query<{ id: string; version_number: number; status: string }>(
      `select id, version_number, status from public.document_versions where document_id = $1`,
      [doc],
    );
    expect(kept).toEqual({
      id: version!.version_id,
      version_number: 1,
      status: 'pending',
    });

    await expect(
      db.root.query(
        `update public.document_owners set ended_at = null
         where document_id = $1 and member_id = $2`,
        [doc, w.members.priya],
      ),
    ).rejects.toThrow(/cannot be changed/);

    await db.as(w.priya, (s) =>
      s.rpc('set_document_manager', { p_document_id: doc, p_member_id: w.members.meena }),
    );
    const [managed] = await db.root.query<{ managed_by_member_id: string }>(
      `select managed_by_member_id from public.documents where id = $1`,
      [doc],
    );
    expect(managed!.managed_by_member_id).toBe(w.members.meena);
    expect(await visible(w.priya, doc)).toEqual([]);
  });

  it('drops steward powers when ownership ends, and lets a remaining confirmed owner share', async () => {
    const w = await world();
    const doc = await db.as(w.priya, (s) =>
      s.rpcValue<string>('create_document', {
        p_family_id: w.familyId,
        p_title: 'Joint policy',
        p_category: 'insurance',
        p_privacy: 'shared',
        p_owner_member_ids: [w.members.priya, w.members.meena],
      }),
    );
    await db.as(w.priya, (s) =>
      s.rpc('set_document_owners', {
        p_document_id: doc,
        p_owner_member_ids: [w.members.meena],
      }),
    );
    await db.as(w.priya, (s) =>
      s.rpc('set_document_manager', { p_document_id: doc, p_member_id: w.members.kavin }),
    );

    expect(await visible(w.priya, doc)).toEqual([]);
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'document',
          p_record_id: doc,
          p_grantee_member_id: w.members.priya,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);

    const grantId = await db.as(w.meena, (s) =>
      s.rpcValue<string>('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.kavin,
      }),
    );
    expect(grantId).toBeTruthy();
    const shares = await db.root.query(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'document_owners'
         and column_name = 'share_percent'`,
    );
    expect(shares).toEqual([]);
  });
});
