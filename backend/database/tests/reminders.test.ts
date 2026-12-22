/**
 * Phase 5D.1 reminder foundation. Synthetic data only.
 * Covers schema, lifecycle, document date history, privacy and MFA.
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
  outsiderFamilyId: string;
  arjun: TestUser;
  priya: TestUser;
  meena: TestUser;
  kavin: TestUser;
  outsider: TestUser;
  members: { arjun: string; priya: string; meena: string; kavin: string; outsider: string };
}

async function world(): Promise<World> {
  familyCounter += 1;
  const memberRole = await systemRoleId(db, 'member');
  const viewerRole = await systemRoleId(db, 'viewer');
  const arjun = await db.createUser({ name: 'Arjun' });
  const familyId = await createFamily(db, arjun, `Reminder Family ${familyCounter}`, 'Arjun');
  const priya = await addUserToFamily(db, arjun, familyId, memberRole, 'Priya');
  const meena = await addUserToFamily(db, arjun, familyId, memberRole, 'Meena');
  const kavin = await addUserToFamily(db, arjun, familyId, viewerRole, 'Kavin');
  const outsider = await db.createUser({ name: 'Outsider' });
  const outsiderFamilyId = await createFamily(db, outsider, `Other Reminder ${familyCounter}`);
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

function createReminder(
  user: TestUser,
  familyId: string,
  options: {
    title?: string;
    kind?: string;
    dueOn?: string;
    privacy?: string;
    owners?: string[] | null;
    assignee?: string | null;
  } = {},
  session?: { aal?: 'aal1' | 'aal2' },
) {
  return db.as(
    user,
    (s) =>
      s.rpcValue<string>('create_reminder', {
        p_family_id: familyId,
        p_title: options.title ?? 'Tax filing',
        p_kind: options.kind ?? 'tax_deadline',
        p_due_on: options.dueOn ?? '2026-12-31',
        p_privacy: options.privacy ?? 'private',
        p_owner_member_ids: options.owners ?? null,
        p_assigned_to_member_id: options.assignee ?? null,
      }),
    session,
  );
}

function visibleReminders(user: TestUser, familyId?: string, session?: { aal?: 'aal1' | 'aal2' }) {
  return db.as(
    user,
    (s) =>
      s.query<{ id: string; title: string; lifecycle: string; due_on: string }>(
        `select id, title, lifecycle, due_on::text as due_on
         from public.reminders
         where $1::uuid is null or family_id = $1
         order by title`,
        [familyId ?? null],
      ),
    session,
  );
}

async function createDocument(user: TestUser, familyId: string, privacy = 'private') {
  return db.as(user, (s) =>
    s.rpcValue<string>('create_document', {
      p_family_id: familyId,
      p_title: 'Passport',
      p_category: 'identity',
      p_privacy: privacy,
      p_owner_member_ids: null,
    }),
  );
}

function setDates(
  user: TestUser,
  documentId: string,
  expiresOn: string | null,
  renewalOn: string | null,
) {
  return db.as(user, (s) =>
    s.rpc('set_document_metadata', {
      p_document_id: documentId,
      p_description: null,
      p_tags: [],
      p_expires_on: expiresOn,
      p_renewal_on: renewalOn,
    }),
  );
}

describe('reminder schema', () => {
  it('seeds family timezone, due-soon window and configurable notice offsets', async () => {
    const w = await world();
    const [settings] = await db.as(w.arjun, (s) =>
      s.query<{ timezone: string; due_soon_days: number }>(
        `select timezone, due_soon_days from public.family_reminder_settings where family_id = $1`,
        [w.familyId],
      ),
    );
    expect(settings).toEqual({ timezone: 'Asia/Kolkata', due_soon_days: 7 });
    const offsets = await db.as(w.arjun, (s) =>
      s.query<{ offset_days: number }>(
        `select offset_days from public.family_reminder_notice_offsets
         where family_id = $1 order by offset_days desc`,
        [w.familyId],
      ),
    );
    expect(offsets.map((row) => row.offset_days)).toEqual([30, 15, 7, 3, 1, 0]);
  });

  it('rejects a cross-family manager and keeps date-only due dates unchanged', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId, { dueOn: '2026-12-31' });
    const [row] = await db.root.query<{ due_on: string; timezone: string }>(
      `select due_on::text as due_on, timezone from public.reminders where id = $1`,
      [id],
    );
    expect(row).toEqual({ due_on: '2026-12-31', timezone: 'Asia/Kolkata' });

    await expect(
      db.root.query(`update public.reminders set managed_by_member_id = $1 where id = $2`, [
        w.members.outsider,
        id,
      ]),
    ).rejects.toThrow(/foreign key|reminders_managed/i);
  });

  it('refuses invalid lifecycle values and deleting a reminder', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId);
    await expect(
      db.root.query(`update public.reminders set lifecycle = 'overdue' where id = $1`, [id]),
    ).rejects.toThrow(/transition is not allowed|reminders_lifecycle_check|check/i);
    await expect(db.root.query(`delete from public.reminders where id = $1`, [id])).rejects.toThrow(
      /never deleted/i,
    );
  });

  it('keeps the reminder when the creating login is deleted', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId, { title: 'Kept after login deletion' });
    await db.as(w.priya, (s) => s.rpc('complete_reminder', { p_reminder_id: id }));
    await db.root.query(`delete from auth.users where id = $1`, [w.priya.id]);
    const [row] = await db.root.query<{
      id: string;
      lifecycle: string;
      created_by_user_id: string | null;
      completed_by_user_id: string | null;
    }>(
      `select id, lifecycle, created_by_user_id, completed_by_user_id
       from public.reminders where id = $1`,
      [id],
    );
    expect(row).toEqual({
      id,
      lifecycle: 'completed',
      created_by_user_id: null,
      completed_by_user_id: null,
    });
  });

  it('keeps 31 December as a date even when UTC is already on 1 January in some zones', async () => {
    const [row] = await db.root.query<{ kolkata: string; utc_date: string; ny: string }>(`
      select private.calendar_date_in_timezone('Asia/Kolkata', timestamptz '2026-12-31 18:29:00+00')::text as kolkata,
             (timestamptz '2026-12-31 18:30:00+00' at time zone 'UTC')::date::text as utc_date,
             private.calendar_date_in_timezone('America/New_York', timestamptz '2026-03-08 07:30:00+00')::text as ny
    `);
    expect(row).toEqual({ kolkata: '2026-12-31', utc_date: '2026-12-31', ny: '2026-03-08' });
    const [stored] = await db.root.query<{ due: string }>(`select date '2026-12-31'::text as due`);
    expect(stored!.due).toBe('2026-12-31');
  });
});

describe('reminder lifecycle', () => {
  it('completes, dismisses, reopens and cancels without rewriting a finished row in place', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId, { title: 'LIC premium' });

    await db.as(w.priya, (s) => s.rpc('complete_reminder', { p_reminder_id: id }));
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('update_reminder', {
          p_reminder_id: id,
          p_title: 'Changed',
          p_kind: 'other',
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      db.root.query(`update public.reminders set title = 'Hacked' where id = $1`, [id]),
    ).rejects.toThrow(/cannot be edited/i);

    await db.as(w.priya, (s) => s.rpc('reopen_reminder', { p_reminder_id: id }));
    await db.as(w.priya, (s) => s.rpc('dismiss_reminder', { p_reminder_id: id }));
    await db.as(w.priya, (s) => s.rpc('reopen_reminder', { p_reminder_id: id }));
    await db.as(w.priya, (s) =>
      s.rpc('reschedule_reminder', { p_reminder_id: id, p_due_on: '2027-01-15' }),
    );
    await db.as(w.priya, (s) => s.rpc('cancel_reminder', { p_reminder_id: id }));

    const [row] = await db.root.query<{ lifecycle: string; cancel_reason: string; due_on: string }>(
      `select lifecycle, cancel_reason, due_on::text as due_on from public.reminders where id = $1`,
      [id],
    );
    expect(row).toEqual({
      lifecycle: 'cancelled',
      cancel_reason: 'steward_cancelled',
      due_on: '2027-01-15',
    });
    await expect(
      db.as(w.priya, (s) => s.rpc('reopen_reminder', { p_reminder_id: id })),
    ).rejects.toThrow(/Not allowed/);
  });

  it('lets a viewer dismiss a family reminder and refuses complete without edit rights', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId, {
      title: 'Family tax',
      privacy: 'family',
    });
    await expect(
      db.as(w.kavin, (s) => s.rpc('complete_reminder', { p_reminder_id: id })),
    ).rejects.toThrow(/Not allowed/);
    await db.as(w.kavin, (s) => s.rpc('dismiss_reminder', { p_reminder_id: id }));
    const [row] = await db.root.query<{ lifecycle: string }>(
      `select lifecycle from public.reminders where id = $1`,
      [id],
    );
    expect(row!.lifecycle).toBe('dismissed');
  });
});

describe('reminder authorization', () => {
  it('hides a private reminder from Family Admin, ungranted members and other families', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId, { title: 'Private passport reminder' });

    expect((await visibleReminders(w.priya, w.familyId)).map((r) => r.id)).toEqual([id]);
    expect(await visibleReminders(w.arjun, w.familyId)).toEqual([]);
    expect(await visibleReminders(w.meena, w.familyId)).toEqual([]);
    expect(await visibleReminders(w.kavin, w.familyId)).toEqual([]);
    expect(await visibleReminders(w.outsider, w.familyId)).toEqual([]);

    const search = await db.as(w.arjun, (s) =>
      s.query(`select title from public.reminders where title ilike '%passport%'`),
    );
    expect(search).toEqual([]);
    const [totals] = await db.as(w.arjun, (s) =>
      s.query<{ count: number }>(`select count(*)::int as count from public.reminders`),
    );
    expect(totals?.count).toBe(0);
  });

  it('shows a shared reminder only after an explicit grant, and editors cannot grant', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId, {
      title: 'Shared reminder',
      privacy: 'shared',
    });
    expect(await visibleReminders(w.meena, w.familyId)).toEqual([]);

    await db.as(w.priya, (s) =>
      s.rpc('grant_record_access', {
        p_record_type: 'reminder',
        p_record_id: id,
        p_grantee_member_id: w.members.meena,
        p_access_level: 'edit',
      }),
    );
    expect((await visibleReminders(w.meena, w.familyId)).map((r) => r.id)).toEqual([id]);
    await db.as(w.meena, (s) =>
      s.rpc('update_reminder', {
        p_reminder_id: id,
        p_title: 'Shared reminder edited',
        p_kind: 'tax_deadline',
      }),
    );
    await expect(
      db.as(w.meena, (s) =>
        s.rpc('grant_record_access', {
          p_record_type: 'reminder',
          p_record_id: id,
          p_grantee_member_id: w.members.kavin,
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });

  it('refuses assignment to a member who cannot already view the reminder', async () => {
    const w = await world();
    await expect(
      createReminder(w.priya, w.familyId, { assignee: w.members.meena }),
    ).rejects.toThrow(/already be allowed to view/i);

    const id = await createReminder(w.priya, w.familyId, { privacy: 'shared' });
    await expect(
      db.as(w.priya, (s) =>
        s.rpc('update_reminder', {
          p_reminder_id: id,
          p_title: 'Tax filing',
          p_kind: 'tax_deadline',
          p_assigned_to_member_id: w.members.meena,
        }),
      ),
    ).rejects.toThrow(/already be allowed to view/i);

    await db.as(w.priya, (s) =>
      s.rpc('grant_record_access', {
        p_record_type: 'reminder',
        p_record_id: id,
        p_grantee_member_id: w.members.meena,
        p_access_level: 'view',
      }),
    );
    await db.as(w.priya, (s) =>
      s.rpc('update_reminder', {
        p_reminder_id: id,
        p_title: 'Tax filing',
        p_kind: 'tax_deadline',
        p_assigned_to_member_id: w.members.meena,
      }),
    );
    const [row] = await db.root.query<{ assigned_to_member_id: string }>(
      `select assigned_to_member_id from public.reminders where id = $1`,
      [id],
    );
    expect(row!.assigned_to_member_id).toBe(w.members.meena);
  });

  it('hides reminders from a removed member on the next query', async () => {
    const w = await world();
    const id = await createReminder(w.meena, w.familyId, { title: 'Meena reminder' });
    expect((await visibleReminders(w.meena, w.familyId)).map((r) => r.id)).toEqual([id]);

    const [membership] = await db.root.query<{ id: string }>(
      `select id from public.family_memberships
       where family_id = $1 and user_id = $2 and status = 'active'`,
      [w.familyId, w.meena.id],
    );
    await db.as(w.arjun, (s) => s.rpc('revoke_membership', { p_membership_id: membership!.id }));
    expect(await visibleReminders(w.meena, w.familyId)).toEqual([]);
    await expect(
      db.as(w.meena, (s) => s.rpc('complete_reminder', { p_reminder_id: id })),
    ).rejects.toThrow(/Not allowed/);
  });

  it('denies AAL1 reads and writes, and denies a session whose TOTP factor was removed', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId);
    expect(await visibleReminders(w.priya, w.familyId, { aal: 'aal1' })).toEqual([]);
    await expect(createReminder(w.priya, w.familyId, {}, { aal: 'aal1' })).rejects.toThrow(
      /authenticator/i,
    );

    const noFactor = await db.createUser({ name: 'No Factor', mfa: false });
    await expect(
      db.as(noFactor, (s) => s.query(`select id from public.reminders`)),
    ).resolves.toEqual([]);

    await db.root.query(`delete from auth.mfa_factors where user_id = $1`, [w.priya.id]);
    expect(await visibleReminders(w.priya, w.familyId)).toEqual([]);
    await expect(
      db.as(w.priya, (s) => s.rpc('complete_reminder', { p_reminder_id: id })),
    ).rejects.toThrow(/authenticator/i);
  });

  it('refuses direct client writes', async () => {
    const w = await world();
    await expect(
      db.as(w.priya, (s) =>
        s.query(
          `insert into public.reminders (family_id, title, kind, due_on, timezone, managed_by_member_id)
           values ($1, 'Nope', 'other', '2026-12-31', 'Asia/Kolkata', $2)`,
          [w.familyId, w.members.priya],
        ),
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);
  });
});

describe('document reminder foundation', () => {
  it('creates independent expiry and renewal reminders and keeps date-only values', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', '2026-12-01');

    const rows = await db.as(w.priya, (s) =>
      s.query<{ kind: string; due_on: string; source_event: string; title: string }>(
        `select kind, due_on::text as due_on, source_event, title
         from public.reminders where source_document_id = $1 order by source_event`,
        [doc],
      ),
    );
    expect(rows).toEqual([
      {
        kind: 'document_expiry',
        due_on: '2026-12-31',
        source_event: 'expiry',
        title: 'Document expiry',
      },
      {
        kind: 'document_renewal',
        due_on: '2026-12-01',
        source_event: 'renewal',
        title: 'Document renewal',
      },
    ]);
    expect(rows.every((row) => row.title !== 'Passport')).toBe(true);
  });

  it('cancels the previous open reminder and keeps lineage when a document date changes', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', null);
    const [first] = await db.root.query<{ id: string }>(
      `select id from public.reminders where source_document_id = $1 and lifecycle = 'open'`,
      [doc],
    );
    await setDates(w.priya, doc, '2027-06-30', null);

    const history = await db.root.query<{
      id: string;
      lifecycle: string;
      due_on: string;
      cancel_reason: string | null;
      replaces_reminder_id: string | null;
    }>(
      `select id, lifecycle, due_on::text as due_on, cancel_reason, replaces_reminder_id
       from public.reminders where source_document_id = $1 order by created_at`,
      [doc],
    );
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      id: first!.id,
      lifecycle: 'cancelled',
      due_on: '2026-12-31',
      cancel_reason: 'source_date_changed',
    });
    expect(history[1]).toMatchObject({
      lifecycle: 'open',
      due_on: '2027-06-30',
      replaces_reminder_id: first!.id,
    });
  });

  it('prevents a second open reminder for the same document event', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', null);
    await expect(
      db.root.query(
        `insert into public.reminders (
           family_id, title, kind, due_on, timezone, source_type, source_document_id, source_event,
           privacy, managed_by_member_id
         ) values ($1, 'Document expiry', 'document_expiry', '2026-12-31', 'Asia/Kolkata',
                   'document', $2, 'expiry', 'private', $3)`,
        [w.familyId, doc, w.members.priya],
      ),
    ).rejects.toThrow(/reminders_open_document_event_key|duplicate/i);
  });

  it('does not change document dates or versions when a reminder is completed', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', '2026-12-01');
    const [reminder] = await db.root.query<{ id: string }>(
      `select id from public.reminders
       where source_document_id = $1 and source_event = 'expiry' and lifecycle = 'open'`,
      [doc],
    );
    await db.as(w.priya, (s) => s.rpc('complete_reminder', { p_reminder_id: reminder!.id }));

    const [document] = await db.root.query<{ expires_on: string; renewal_on: string }>(
      `select expires_on::text as expires_on, renewal_on::text as renewal_on
       from public.documents where id = $1`,
      [doc],
    );
    expect(document).toEqual({ expires_on: '2026-12-31', renewal_on: '2026-12-01' });
    const versions = await db.root.query(
      `select id from public.document_versions where document_id = $1`,
      [doc],
    );
    expect(versions).toEqual([]);
  });

  it('leaves reminder history unchanged when a new document version is reserved', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', null);
    const before = await db.root.query(
      `select id, lifecycle, due_on from public.reminders where source_document_id = $1`,
      [doc],
    );
    await db.as(w.priya, (s) =>
      s.rpc('begin_document_version', {
        p_document_id: doc,
        p_declared_mime_type: 'application/pdf',
        p_declared_size_bytes: 12,
      }),
    );
    const after = await db.root.query(
      `select id, lifecycle, due_on from public.reminders where source_document_id = $1`,
      [doc],
    );
    expect(after).toEqual(before);
  });

  it('hides a private document reminder from Family Admin and follows a grant on the document', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId, 'private');
    await setDates(w.priya, doc, '2026-12-31', null);
    expect(await visibleReminders(w.arjun, w.familyId)).toEqual([]);
    expect(await visibleReminders(w.meena, w.familyId)).toEqual([]);

    await db.as(w.priya, (s) =>
      s.rpc('set_document_privacy', { p_document_id: doc, p_privacy: 'shared' }),
    );
    expect(await visibleReminders(w.meena, w.familyId)).toEqual([]);
    await db.as(w.priya, (s) =>
      s.rpc('grant_record_access', {
        p_record_type: 'document',
        p_record_id: doc,
        p_grantee_member_id: w.members.meena,
        p_access_level: 'view',
      }),
    );
    expect((await visibleReminders(w.meena, w.familyId)).map((r) => r.title)).toEqual([
      'Document expiry',
    ]);
  });

  it('cancels open generated reminders when the source date is cleared or the document is archived', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', '2026-12-01');
    await setDates(w.priya, doc, '2026-12-31', null);
    const afterClear = await db.root.query<{
      source_event: string;
      lifecycle: string;
      cancel_reason: string | null;
    }>(
      `select source_event, lifecycle, cancel_reason from public.reminders
       where source_document_id = $1 order by source_event, created_at`,
      [doc],
    );
    expect(afterClear).toEqual([
      { source_event: 'expiry', lifecycle: 'open', cancel_reason: null },
      { source_event: 'renewal', lifecycle: 'cancelled', cancel_reason: 'source_date_cleared' },
    ]);

    await db.as(w.priya, (s) => s.rpc('archive_document', { p_document_id: doc }));
    const afterArchive = await db.root.query<{ lifecycle: string; cancel_reason: string | null }>(
      `select lifecycle, cancel_reason from public.reminders
       where source_document_id = $1 and source_event = 'expiry'`,
      [doc],
    );
    expect(afterArchive).toEqual([{ lifecycle: 'cancelled', cancel_reason: 'source_archived' }]);
  });

  it('writes identifier-only reminder audit metadata', async () => {
    const w = await world();
    const id = await createReminder(w.priya, w.familyId, { title: 'Secret premium title' });
    await db.as(w.priya, (s) => s.rpc('complete_reminder', { p_reminder_id: id }));
    const audit = await db.root.query<{ action: string; metadata: Record<string, unknown> }>(
      `select action, metadata from public.audit_logs where target_id = $1 order by id`,
      [id],
    );
    expect(audit.map((row) => row.action)).toEqual(['reminder.created', 'reminder.completed']);
    expect(JSON.stringify(audit)).not.toMatch(/Secret premium title|tax_deadline details/i);
    expect(audit[0]!.metadata).toEqual({ kind: 'tax_deadline', generated: false });
  });
});

describe('document reminder integration', () => {
  it('does not recreate a completed reminder when the document date is unchanged', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', null);
    const [open] = await db.root.query<{ id: string }>(
      `select id from public.reminders
       where source_document_id = $1 and source_event = 'expiry' and lifecycle = 'open'`,
      [doc],
    );
    await db.as(w.priya, (s) => s.rpc('complete_reminder', { p_reminder_id: open!.id }));
    await setDates(w.priya, doc, '2026-12-31', null);
    const rows = await db.root.query<{ lifecycle: string; due_on: string }>(
      `select lifecycle, due_on::text as due_on from public.reminders
       where source_document_id = $1 and source_event = 'expiry' order by created_at`,
      [doc],
    );
    expect(rows).toEqual([{ lifecycle: 'completed', due_on: '2026-12-31' }]);
  });

  it('creates a new open reminder after completion when the document date later changes', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await setDates(w.priya, doc, '2026-12-31', null);
    const [open] = await db.root.query<{ id: string }>(
      `select id from public.reminders
       where source_document_id = $1 and lifecycle = 'open'`,
      [doc],
    );
    await db.as(w.priya, (s) => s.rpc('complete_reminder', { p_reminder_id: open!.id }));
    await setDates(w.priya, doc, '2027-06-30', null);
    const rows = await db.root.query<{
      lifecycle: string;
      due_on: string;
      replaces_reminder_id: string | null;
    }>(
      `select lifecycle, due_on::text as due_on, replaces_reminder_id
       from public.reminders where source_document_id = $1 order by created_at`,
      [doc],
    );
    expect(rows).toEqual([
      { lifecycle: 'completed', due_on: '2026-12-31', replaces_reminder_id: null },
      { lifecycle: 'open', due_on: '2027-06-30', replaces_reminder_id: open!.id },
    ]);
  });

  it('backfills dated documents idempotently and stays unavailable to clients', async () => {
    const w = await world();
    const doc = await createDocument(w.priya, w.familyId);
    await db.root.query(
      `update public.documents set expires_on = '2026-12-31', renewal_on = '2026-12-01' where id = $1`,
      [doc],
    );
    expect(
      await db.root.query(`select id from public.reminders where source_document_id = $1`, [doc]),
    ).toEqual([]);

    await db.root.query(`select private.backfill_document_reminders()`);
    const first = await db.root.query<{ source_event: string; due_on: string; lifecycle: string }>(
      `select source_event, due_on::text as due_on, lifecycle
       from public.reminders where source_document_id = $1 order by source_event`,
      [doc],
    );
    expect(first).toEqual([
      { source_event: 'expiry', due_on: '2026-12-31', lifecycle: 'open' },
      { source_event: 'renewal', due_on: '2026-12-01', lifecycle: 'open' },
    ]);

    await db.root.query(`select private.backfill_document_reminders()`);
    const second = await db.root.query(
      `select id from public.reminders where source_document_id = $1`,
      [doc],
    );
    expect(second).toHaveLength(2);

    await expect(
      db.as(w.priya, (s) => s.query(`select private.backfill_document_reminders()`)),
    ).rejects.toThrow(/permission denied/i);
  });
});
