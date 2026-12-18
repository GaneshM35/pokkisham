/**
 * The record privacy model, exercised through a test-only record table wired
 * the way every Milestone 3+ record table must be (see support/sample-records.sql).
 *
 * Central rule under test: administration never implies data access.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestDatabase,
  supportSql,
  type TestDatabase,
  type TestUser,
} from './support/harness';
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
  db = await createTestDatabase([supportSql('sample-records.sql')]);
}, 120_000);

afterAll(() => db?.close());

interface Family {
  familyId: string;
  arjun: TestUser; // Family Admin
  priya: TestUser; // Member
  kavin: TestUser; // Viewer
  ravi: TestUser; // Custom role: manage_members only — administration without data access
  outsider: TestUser; // Admin of an unrelated family
  members: { arjun: string; priya: string; kavin: string; ravi: string; lakshmi: string };
  records: Record<
    'priyaPrivate' | 'joint' | 'familyWide' | 'sharedWithKavin' | 'adminOnly' | 'lakshmiPrivate',
    string
  >;
}

async function insertRecord(
  familyId: string,
  title: string,
  amount: string,
  privacy: string,
  managedBy: string,
  owners: [memberId: string, share: string][],
): Promise<string> {
  const [row] = await db.root.query<{ id: string }>(
    `insert into sample_records (family_id, title, amount, privacy, managed_by_member_id)
     values ($1, $2, $3, $4, $5) returning id`,
    [familyId, title, amount, privacy, managedBy],
  );
  for (const [memberId, share] of owners) {
    await db.root.query(
      `insert into sample_record_owners (record_id, family_id, member_id, share_percent)
       values ($1, $2, $3, $4)`,
      [row!.id, familyId, memberId, share],
    );
  }
  return row!.id;
}

async function buildFamily(): Promise<Family> {
  const memberRole = await systemRoleId(db, 'member');
  const viewerRole = await systemRoleId(db, 'viewer');

  const arjun = await db.createUser({ name: 'Arjun' });
  const familyId = await createFamily(db, arjun, 'Iyer Family', 'Arjun');
  const priya = await addUserToFamily(db, arjun, familyId, memberRole, 'Priya');
  const kavin = await addUserToFamily(db, arjun, familyId, viewerRole, 'Kavin');
  const managerRole = await db.as(arjun, (s) =>
    s.rpcValue<string>('create_custom_role', {
      p_family_id: familyId,
      p_name: 'Membership manager',
      p_permissions: ['manage_members'],
    }),
  );
  const ravi = await addUserToFamily(db, arjun, familyId, managerRole, 'Ravi');
  const lakshmi = await db.as(arjun, (s) =>
    s.rpcValue<string>('add_family_member', {
      p_family_id: familyId,
      p_display_name: 'Lakshmi',
      p_relationship: 'Mother',
    }),
  );
  const outsider = await db.createUser({ name: 'Outsider' });
  await createFamily(db, outsider, 'Other Family');

  const members = {
    arjun: await memberIdOf(db, familyId, arjun),
    priya: priya.memberId,
    kavin: kavin.memberId,
    ravi: ravi.memberId,
    lakshmi,
  };

  const records = {
    priyaPrivate: await insertRecord(
      familyId,
      'Priya savings',
      '100000',
      'private',
      members.priya,
      [[members.priya, '100']],
    ),
    joint: await insertRecord(familyId, 'Joint deposit', '500000', 'private', members.arjun, [
      [members.arjun, '60'],
      [members.priya, '40'],
    ]),
    familyWide: await insertRecord(familyId, 'Family gold', '250000', 'family', members.arjun, [
      [members.arjun, '100'],
    ]),
    sharedWithKavin: await insertRecord(familyId, 'Priya fund', '75000', 'shared', members.priya, [
      [members.priya, '100'],
    ]),
    adminOnly: await insertRecord(familyId, 'Priya will', '1', 'admin_only', members.priya, [
      [members.priya, '100'],
    ]),
    lakshmiPrivate: await insertRecord(
      familyId,
      'Lakshmi pension',
      '300000',
      'private',
      members.priya,
      [[members.lakshmi, '100']],
    ),
  };

  await db.root.query(
    `insert into record_access_grants (family_id, record_type, record_id, grantee_member_id, granted_by_user_id)
     values ($1, 'sample_record', $2, $3, $4)`,
    [familyId, records.sharedWithKavin, members.kavin, priya.user.id],
  );

  return {
    familyId,
    arjun,
    priya: priya.user,
    kavin: kavin.user,
    ravi: ravi.user,
    outsider,
    members,
    records,
  };
}

async function visibleTitles(user: TestUser): Promise<string[]> {
  const rows = await db.as(user, (s) =>
    s.query<{ title: string }>(`select title from sample_records order by title`),
  );
  return rows.map((r) => r.title);
}

describe('record visibility by privacy level', () => {
  let f: Family;
  beforeAll(async () => {
    f = await buildFamily();
  }, 60_000);

  it('does not let a Family Admin see other members’ private records', async () => {
    expect(await visibleTitles(f.arjun)).toEqual([
      'Family gold',
      'Joint deposit', // Arjun is a 60% legal owner
      'Priya will', // admin_only: Priya chose to share it with workspace admins
    ]);
  });

  it('shows owners and managers everything they own or manage', async () => {
    expect(await visibleTitles(f.priya)).toEqual([
      'Family gold',
      'Joint deposit',
      'Lakshmi pension', // Priya manages it for Lakshmi, who has no login
      'Priya fund',
      'Priya savings',
      'Priya will',
    ]);
  });

  it('shows a viewer family-wide records plus records explicitly shared with them', async () => {
    expect(await visibleTitles(f.kavin)).toEqual(['Family gold', 'Priya fund']);
  });

  it('gives administration-only roles no data access at all', async () => {
    expect(await visibleTitles(f.ravi)).toEqual([]);
    // …while they can still do their administrative job.
    await expect(
      db.as(f.ravi, (s) =>
        s.rpc('add_family_member', { p_family_id: f.familyId, p_display_name: 'New baby' }),
      ),
    ).resolves.toHaveLength(1);
    const people = await db.as(f.ravi, (s) =>
      s.query(`select id from family_members where family_id = $1`, [f.familyId]),
    );
    expect(people.length).toBeGreaterThan(0);
  });

  it('gives other families nothing', async () => {
    expect(await visibleTitles(f.outsider)).toEqual([]);
    const owners = await db.as(f.outsider, (s) => s.query(`select * from sample_record_owners`));
    expect(owners).toEqual([]);
  });

  it('applies the same filter to aggregates, searches and exports', async () => {
    const totals = await db.as(f.arjun, (s) =>
      s.query<{ total: string; records: number }>(
        `select total::text, records from sample_record_totals where family_id = $1`,
        [f.familyId],
      ),
    );
    // 250000 + 500000 + 1 — Priya's and Lakshmi's private amounts are not included.
    expect(totals).toEqual([{ total: '750001.0000', records: 3 }]);

    const directSum = await db.as(f.arjun, (s) =>
      s.query<{ sum: string }>(`select sum(amount)::text as sum from sample_records`),
    );
    expect(directSum).toEqual([{ sum: '750001.0000' }]);

    const search = await db.as(f.arjun, (s) =>
      s.query(`select title from sample_records where title ilike '%priya%'`),
    );
    expect(search).toEqual([{ title: 'Priya will' }]);

    const exported = await db.as(f.kavin, (s) =>
      s.query(`select row_to_json(r) as row from sample_records r`),
    );
    expect(exported).toHaveLength(2);
  });

  it('shows legal-owner rows only for visible records', async () => {
    const rows = await db.as(f.kavin, (s) =>
      s.query<{ record_id: string }>(`select record_id from sample_record_owners`),
    );
    expect(rows.map((r) => r.record_id).sort()).toEqual(
      [f.records.familyWide, f.records.sharedWithKavin].sort(),
    );
  });
});

describe('writing records', () => {
  let f: Family;
  beforeAll(async () => {
    f = await buildFamily();
  }, 60_000);

  it('requires create permission and that the creator manages the record', async () => {
    const insert = (user: TestUser, managedBy: string, familyId = f.familyId) =>
      db.as(user, (s) =>
        s.query(
          `insert into sample_records (family_id, title, amount, privacy, managed_by_member_id)
           values ($1, 'New', '1', 'private', $2)`,
          [familyId, managedBy],
        ),
      );

    await expect(insert(f.priya, f.members.priya)).resolves.toBeDefined();
    await expect(insert(f.priya, f.members.arjun)).rejects.toThrow(/row-level security/);
    await expect(insert(f.kavin, f.members.kavin)).rejects.toThrow(/row-level security/);
    await expect(insert(f.outsider, f.members.arjun)).rejects.toThrow(/row-level security/);
  });

  it('lets editors change family-wide records, but never invisible ones', async () => {
    const update = (user: TestUser, id: string) =>
      db.as(user, (s) =>
        s.query(`update sample_records set title = title || '!' where id = $1 returning id`, [id]),
      );

    expect(await update(f.priya, f.records.familyWide)).toHaveLength(1);
    expect(await update(f.kavin, f.records.familyWide)).toHaveLength(0);
    expect(await update(f.arjun, f.records.priyaPrivate)).toHaveLength(0);
    expect(await update(f.kavin, f.records.sharedWithKavin)).toHaveLength(0);
  });

  it('honours edit-level grants', async () => {
    const memberRole = await systemRoleId(db, 'member');
    const sita = await addUserToFamily(db, f.arjun, f.familyId, memberRole, 'Sita');
    await db.root.query(
      `insert into record_access_grants (family_id, record_type, record_id, grantee_member_id, access_level)
       values ($1, 'sample_record', $2, $3, 'edit')`,
      [f.familyId, f.records.priyaPrivate, sita.memberId],
    );
    // A grant does nothing while the record is private…
    const before = await db.as(sita.user, (s) =>
      s.query(`update sample_records set amount = 1 where id = $1 returning id`, [
        f.records.priyaPrivate,
      ]),
    );
    expect(before).toHaveLength(0);
    // …and applies once the owner switches it to "shared".
    await db.root.query(`update sample_records set privacy = 'shared' where id = $1`, [
      f.records.priyaPrivate,
    ]);
    const after = await db.as(sita.user, (s) =>
      s.query(`update sample_records set amount = 1 where id = $1 returning id`, [
        f.records.priyaPrivate,
      ]),
    );
    expect(after).toHaveLength(1);
  });

  it('rejects legal owners from another family', async () => {
    const otherFamilyMember = await memberIdOf(
      db,
      (
        await db.root.query<{ family_id: string }>(
          `select family_id from family_memberships where user_id = $1`,
          [f.outsider.id],
        )
      )[0]!.family_id,
      f.outsider,
    );
    await expect(
      db.root.query(
        `insert into sample_record_owners (record_id, family_id, member_id, share_percent)
         values ($1, $2, $3, 10)`,
        [f.records.familyWide, f.familyId, otherFamilyMember],
      ),
    ).rejects.toThrow(/foreign key/);
  });
});

describe('membership changes never change legal ownership', () => {
  it('revokes a removed owner’s access without touching records, shares or ownership', async () => {
    const f = await buildFamily();
    const priyaMembership = (
      await db.root.query<{ id: string }>(
        `select id from family_memberships where user_id = $1 and family_id = $2 and status = 'active'`,
        [f.priya.id, f.familyId],
      )
    )[0]!.id;

    const ownershipBefore = await db.root.query(
      `select record_id, member_id, share_percent::text from sample_record_owners order by 1, 2`,
    );

    await db.as(f.arjun, (s) => s.rpc('revoke_membership', { p_membership_id: priyaMembership }));

    expect(await visibleTitles(f.priya)).toEqual([]);

    // Records, owners and joint shares are all intact.
    const recordCount = await db.root.query<{ n: number }>(
      `select count(*)::integer as n from sample_records where family_id = $1`,
      [f.familyId],
    );
    expect(recordCount).toEqual([{ n: 6 }]);
    expect(
      await db.root.query(
        `select record_id, member_id, share_percent::text from sample_record_owners order by 1, 2`,
      ),
    ).toEqual(ownershipBefore);
    const joint = await db.root.query(
      `select member_id, share_percent::text as share from sample_record_owners
       where record_id = $1 order by share_percent desc`,
      [f.records.joint],
    );
    expect(joint).toEqual([
      { member_id: f.members.arjun, share: '60.0000' },
      { member_id: f.members.priya, share: '40.0000' },
    ]);

    // Removing Priya does not open her private records to the admin either;
    // only the record she had already marked admin-only stays visible to admins.
    expect(await visibleTitles(f.arjun)).toEqual(['Family gold', 'Joint deposit', 'Priya will']);
  });

  it('restores access when the same person rejoins', async () => {
    const f = await buildFamily();
    const membership = (
      await db.root.query<{ id: string }>(
        `select id from family_memberships where user_id = $1 and status = 'active' and family_id = $2`,
        [f.priya.id, f.familyId],
      )
    )[0]!.id;
    await db.as(f.arjun, (s) => s.rpc('revoke_membership', { p_membership_id: membership }));

    const { token } = await invite(
      db,
      f.arjun,
      f.familyId,
      f.priya.email,
      await systemRoleId(db, 'member'),
    );
    await accept(db, f.priya, token);

    expect(await memberIdOf(db, f.familyId, f.priya)).toBe(f.members.priya);
    expect(await visibleTitles(f.priya)).toContain('Priya savings');
  });

  it('revokes sharing grants when the grantee is removed, so rejoining does not revive them', async () => {
    const f = await buildFamily();
    const membership = (
      await db.root.query<{ id: string }>(
        `select id from family_memberships where user_id = $1 and status = 'active' and family_id = $2`,
        [f.kavin.id, f.familyId],
      )
    )[0]!.id;
    await db.as(f.arjun, (s) => s.rpc('revoke_membership', { p_membership_id: membership }));

    const { token } = await invite(
      db,
      f.arjun,
      f.familyId,
      f.kavin.email,
      await systemRoleId(db, 'viewer'),
    );
    await accept(db, f.kavin, token);

    expect(await visibleTitles(f.kavin)).toEqual(['Family gold']);
  });

  it('lets a person without a login be a legal owner, and keeps ownership when they get one', async () => {
    const f = await buildFamily();
    const lakshmi = await db.createUser({ name: 'Lakshmi' });

    const { token } = await invite(
      db,
      f.arjun,
      f.familyId,
      lakshmi.email,
      await systemRoleId(db, 'viewer'),
      {
        memberId: f.members.lakshmi,
      },
    );
    await accept(db, lakshmi, token);

    // As legal owner she now sees her own private record, even as a Viewer.
    expect(await visibleTitles(lakshmi)).toEqual(['Family gold', 'Lakshmi pension']);
    const owners = await db.root.query(
      `select member_id, share_percent::text as share from sample_record_owners where record_id = $1`,
      [f.records.lakshmiPrivate],
    );
    expect(owners).toEqual([{ member_id: f.members.lakshmi, share: '100.0000' }]);
  });
});
