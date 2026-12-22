/**
 * Phase 5D.5 in-app notifications. Synthetic data only.
 * The materialiser is invoked directly; pg_cron is not required locally.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase, type TestUser } from './support/harness';
import { addUserToFamily, createFamily, memberIdOf, systemRoleId } from './support/scenario';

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
  members: { arjun: string; priya: string };
}

async function world(): Promise<World> {
  familyCounter += 1;
  const adminRole = await systemRoleId(db, 'admin');
  const arjun = await db.createUser({ name: 'Arjun' });
  const familyId = await createFamily(db, arjun, `Notify Family ${familyCounter}`, 'Arjun');
  const priya = await addUserToFamily(db, arjun, familyId, adminRole, 'Priya');
  return {
    familyId,
    arjun,
    priya: priya.user,
    members: {
      arjun: await memberIdOf(db, familyId, arjun),
      priya: priya.memberId,
    },
  };
}

function createPrivateReminder(user: TestUser, familyId: string, dueOn: string) {
  return db.as(user, (s) =>
    s.rpcValue<string>('create_reminder', {
      p_family_id: familyId,
      p_title: 'Private tax filing',
      p_kind: 'tax_deadline',
      p_due_on: dueOn,
      p_privacy: 'private',
    }),
  );
}

async function materialize(at: string) {
  const [row] = await db.root.query<{ materialize_due_notifications: number }>(
    `select private.materialize_due_notifications($1::timestamptz)`,
    [at],
  );
  return row?.materialize_due_notifications ?? 0;
}

describe('in-app reminder notifications', () => {
  it('does not let clients execute the materialiser', async () => {
    const [row] = await db.root.query<{ auth: boolean; anon: boolean }>(`
      select has_function_privilege('authenticated', p.oid, 'execute') as auth,
             has_function_privilege('anon', p.oid, 'execute') as anon
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname = 'materialize_due_notifications'
    `);
    expect(row).toEqual({ auth: false, anon: false });
  });

  it('creates one generic notice after the family-local notice hour and stays idempotent', async () => {
    const w = await world();
    // 30-day notice for 21 Jan 2027 is 22 Dec 2026. No earlier default offset is due yet.
    const reminderId = await createPrivateReminder(w.arjun, w.familyId, '2027-01-21');

    await materialize('2026-12-22T02:30:00Z'); // 08:00 IST, before 09:00
    expect(
      await db.root.query(`select id from public.notifications where reminder_id = $1`, [
        reminderId,
      ]),
    ).toEqual([]);
    await materialize('2026-12-22T03:30:00Z'); // 09:00 IST
    await materialize('2026-12-22T04:30:00Z');

    const ownerRows = await db.as(w.arjun, (s) =>
      s.query<{ reminder_id: string; offset_days: number; occurrence_on: string }>(
        `select reminder_id, offset_days, occurrence_on::text
           from public.notifications
          where reminder_id = $1`,
        [reminderId],
      ),
    );
    expect(ownerRows).toEqual([
      { reminder_id: reminderId, offset_days: 30, occurrence_on: '2027-01-21' },
    ]);

    const columns = await db.root.query<{ column_name: string }>(`
      select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'notifications'
    `);
    expect(columns.map((row) => row.column_name)).not.toContain('title');
    expect(columns.map((row) => row.column_name)).not.toContain('body');
  });

  it('does not notify Family Admin about another member’s private reminder', async () => {
    const w = await world();
    const reminderId = await createPrivateReminder(w.arjun, w.familyId, '2027-01-21');
    await materialize('2026-12-22T03:30:00Z');

    expect(
      await db.as(w.priya, (s) =>
        s.query(`select id from public.notifications where reminder_id = $1`, [reminderId]),
      ),
    ).toEqual([]);
    expect(
      await db.as(w.arjun, (s) =>
        s.query(`select id from public.notifications where reminder_id = $1`, [reminderId]),
      ),
    ).toHaveLength(1);
  });

  it('catch-up creates only the latest missed notice, not every historical offset', async () => {
    const w = await world();
    const reminderId = await createPrivateReminder(w.arjun, w.familyId, '2026-12-31');
    await materialize('2026-12-28T03:30:00Z');
    const rows = await db.root.query<{ offset_days: number }>(
      `select offset_days from public.notifications where reminder_id = $1 order by offset_days`,
      [reminderId],
    );
    expect(rows).toEqual([{ offset_days: 3 }]);
  });

  it('hides notices after reminder completion and denies AAL1 reads', async () => {
    const w = await world();
    const reminderId = await createPrivateReminder(w.arjun, w.familyId, '2027-01-21');
    await materialize('2026-12-22T03:30:00Z');
    const [notice] = await db.as(w.arjun, (s) =>
      s.query<{ id: string }>(`select id from public.notifications where reminder_id = $1`, [
        reminderId,
      ]),
    );
    expect(notice?.id).toBeTruthy();

    expect(
      await db.as(
        w.arjun,
        (s) => s.query(`select id from public.notifications where reminder_id = $1`, [reminderId]),
        { aal: 'aal1' },
      ),
    ).toEqual([]);

    await db.as(w.arjun, (s) => s.rpc('complete_reminder', { p_reminder_id: reminderId }));
    expect(
      await db.as(w.arjun, (s) =>
        s.query(`select id from public.notifications where reminder_id = $1`, [reminderId]),
      ),
    ).toEqual([]);

    await expect(
      db.as(w.arjun, (s) => s.rpc('mark_notification_read', { p_notification_id: notice!.id })),
    ).rejects.toThrow(/Not allowed/);
  });

  it('hides another family’s notices and refuses a non-recipient mark-read', async () => {
    const w = await world();
    const outsider = await db.createUser({ name: 'Kavin' });
    const otherFamily = await createFamily(db, outsider, 'Other Notify Family', 'Kavin');
    const reminderId = await createPrivateReminder(w.arjun, w.familyId, '2027-01-21');
    await createPrivateReminder(outsider, otherFamily, '2027-01-21');
    await materialize('2026-12-22T03:30:00Z');
    const [notice] = await db.as(w.arjun, (s) =>
      s.query<{ id: string }>(`select id from public.notifications where reminder_id = $1`, [
        reminderId,
      ]),
    );
    expect(
      await db.as(outsider, (s) =>
        s.query(`select id from public.notifications where reminder_id = $1`, [reminderId]),
      ),
    ).toEqual([]);
    await expect(
      db.as(w.priya, (s) => s.rpc('mark_notification_read', { p_notification_id: notice!.id })),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.as(w.arjun, (s) =>
        s.query(
          `insert into public.notifications (
             family_id, reminder_id, recipient_user_id, recipient_member_id,
             offset_days, occurrence_on, deliver_after
           ) values ($1, $2, $3, $4, 7, '2027-01-21', now())`,
          [w.familyId, reminderId, w.arjun.id, w.members.arjun],
        ),
      ),
    ).rejects.toThrow(/permission denied|42501/i);
  });

  it('uses the family-local hour instead of UTC for notice delivery', async () => {
    const w = await world();
    await db.as(w.arjun, (s) =>
      s.rpc('update_family_reminder_settings', {
        p_family_id: w.familyId,
        p_timezone: 'America/Los_Angeles',
        p_due_soon_days: 7,
        p_notice_hour: 9,
        p_notice_offsets: [30, 15, 7, 3, 1, 0],
      }),
    );
    const reminderId = await createPrivateReminder(w.arjun, w.familyId, '2027-01-21');
    await materialize('2026-12-22T03:30:00Z'); // 19:30 on 21 Dec in Los Angeles
    expect(
      await db.root.query(`select id from public.notifications where reminder_id = $1`, [
        reminderId,
      ]),
    ).toEqual([]);
    await materialize('2026-12-22T17:00:00Z'); // 09:00 on 22 Dec in Los Angeles
    expect(
      await db.root.query(
        `select offset_days, occurrence_on::text as occurrence_on
           from public.notifications where reminder_id = $1`,
        [reminderId],
      ),
    ).toEqual([{ offset_days: 30, occurrence_on: '2027-01-21' }]);
  });

  it('lets the recipient mark a visible notice read', async () => {
    const w = await world();
    const reminderId = await createPrivateReminder(w.arjun, w.familyId, '2027-01-21');
    await materialize('2026-12-22T03:30:00Z');
    const [notice] = await db.as(w.arjun, (s) =>
      s.query<{ id: string }>(`select id from public.notifications where reminder_id = $1`, [
        reminderId,
      ]),
    );
    await db.as(w.arjun, (s) => s.rpc('mark_notification_read', { p_notification_id: notice!.id }));
    const [row] = await db.as(w.arjun, (s) =>
      s.query<{ read_at: string | null }>(
        `select read_at from public.notifications where id = $1`,
        [notice!.id],
      ),
    );
    expect(row?.read_at).toBeTruthy();
  });
});
