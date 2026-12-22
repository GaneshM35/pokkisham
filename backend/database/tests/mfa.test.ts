/**
 * Mandatory TOTP. Password-only sessions must not read or change family data,
 * including through RPCs that bypass RLS. A live verified factor is required
 * even when the token still says aal2.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase, type TestUser } from './support/harness';
import { createFamily } from './support/scenario';

const PROTECTED_TABLES = [
  'families',
  'family_members',
  'permissions',
  'roles',
  'role_permissions',
  'family_memberships',
  'family_invitations',
  'record_access_grants',
  'audit_logs',
  'owner_access_confirmations',
  'documents',
  'document_owners',
  'document_versions',
  'family_reminder_settings',
  'family_reminder_notice_offsets',
  'reminders',
  'reminder_owners',
  'reminder_notice_offsets',
  'notifications',
] as const;

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
}, 120_000);

afterAll(() => db?.close());

async function enrolledMember(): Promise<{ user: TestUser; familyId: string }> {
  const user = await db.createUser({ name: 'Meera' });
  const familyId = await createFamily(db, user, 'MFA Family', 'Meera');
  return { user, familyId };
}

describe('protected session', () => {
  it('keeps require_user as an authentication check', async () => {
    const [row] = await db.root.query<{ def: string }>(
      `select pg_get_functiondef('private.require_user()'::regprocedure) as def`,
    );
    expect(row!.def).toContain('auth.uid()');
    expect(row!.def).not.toMatch(/aal|mfa_factors|require_protected_session/);
  });

  it('denies AAL1 reads of every protected table, including own memberships and audit rows', async () => {
    const { user } = await enrolledMember();

    for (const table of PROTECTED_TABLES) {
      const rows = await db.as(user, (s) => s.query(`select 1 from public.${table} limit 5`), {
        aal: 'aal1',
      });
      expect(rows, table).toEqual([]);
    }

    const own = await db.as(
      user,
      (s) => s.query(`select id from public.family_memberships where user_id = $1`, [user.id]),
      { aal: 'aal1' },
    );
    expect(own).toEqual([]);

    const audit = await db.as(
      user,
      (s) => s.query(`select id from public.audit_logs where actor_user_id = $1`, [user.id]),
      { aal: 'aal1' },
    );
    expect(audit).toEqual([]);
  });

  it('denies AAL1 writes on protected tables and still allows the caller’s display name', async () => {
    const { user, familyId } = await enrolledMember();

    await expect(
      db.as(
        user,
        (s) =>
          s.query(`insert into public.families (name, created_by_user_id) values ('Nope', $1)`, [
            user.id,
          ]),
        { aal: 'aal1' },
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);

    await expect(
      db.as(
        user,
        (s) => s.query(`update public.families set name = 'Nope' where id = $1`, [familyId]),
        { aal: 'aal1' },
      ),
    ).rejects.toThrow(/permission denied|row-level security/i);

    await expect(
      db.as(user, (s) => s.query(`delete from public.families where id = $1`, [familyId]), {
        aal: 'aal1',
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const profile = await db.as(
      user,
      (s) =>
        s.query<{ display_name: string }>(
          `update public.user_profiles set display_name = 'Meera S' where id = $1 returning display_name`,
          [user.id],
        ),
      { aal: 'aal1' },
    );
    expect(profile).toEqual([{ display_name: 'Meera S' }]);

    const own = await db.as(
      user,
      (s) => s.query<{ display_name: string }>(`select display_name from public.user_profiles`),
      { aal: 'aal1' },
    );
    expect(own).toEqual([{ display_name: 'Meera S' }]);
  });

  it('denies AAL2 when the user has no verified TOTP factor', async () => {
    const user = await db.createUser({ name: 'No Factor', mfa: false });
    const rows = await db.as(user, (s) => s.query(`select id from public.families`));
    expect(rows).toEqual([]);
    await expect(
      db.as(user, (s) => s.rpc('create_family', { p_name: 'Nope', p_display_name: 'No Factor' })),
    ).rejects.toThrow(/authenticator/i);
  });

  it('allows family access only with AAL2 and a verified TOTP factor', async () => {
    const { user, familyId } = await enrolledMember();
    const rows = await db.as(user, (s) =>
      s.query<{ id: string }>(`select id from public.families where id = $1`, [familyId]),
    );
    expect(rows).toEqual([{ id: familyId }]);
  });

  it('denies direct RPC calls at AAL1, including invitation preview and family creation', async () => {
    const { user, familyId } = await enrolledMember();
    const calls: [string, Record<string, unknown>][] = [
      ['create_family', { p_name: 'Nope', p_display_name: 'Meera' }],
      ['get_invitation', { p_token: 'not-a-real-token' }],
      ['get_my_permissions', { p_family_id: familyId }],
      ['leave_family', { p_family_id: familyId }],
    ];

    for (const [fn, args] of calls) {
      await expect(
        db.as(user, (s) => s.rpc(fn, args), { aal: 'aal1' }),
        fn,
      ).rejects.toThrow(/authenticator/i);
    }
  });

  it('denies a forged local aal2 claim when no verified factor exists', async () => {
    const user = await db.createUser({ name: 'Forged', mfa: false });
    await expect(
      db.as(user, (s) => s.rpc('create_family', { p_name: 'Nope', p_display_name: 'Forged' }), {
        aal: 'aal2',
      }),
    ).rejects.toThrow(/authenticator/i);
  });

  it('denies the next protected query after the factor is removed, even if the token still says aal2', async () => {
    const { user, familyId } = await enrolledMember();
    await db.root.query(`delete from auth.mfa_factors where user_id = $1`, [user.id]);

    const rows = await db.as(user, (s) =>
      s.query(`select id from public.families where id = $1`, [familyId]),
    );
    expect(rows).toEqual([]);
    await expect(
      db.as(user, (s) => s.rpc('get_my_permissions', { p_family_id: familyId })),
    ).rejects.toThrow(/authenticator/i);
  });

  it('keeps act_as and upload completion unavailable to clients', async () => {
    const { user } = await enrolledMember();

    await expect(
      db.as(user, (s) => s.query(`select private.act_as($1)`, [user.id])),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      db.as(null, (s) => s.query(`select private.act_as($1)`, [user.id])),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      db.as(user, (s) =>
        s.query(
          `select public.complete_document_version(
             '00000000-0000-4000-8000-000000000001', $1, 'application/pdf', 1, repeat('a', 64)
           )`,
          [user.id],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      db.as(user, (s) =>
        s.query(
          `select public.reject_document_version(
             '00000000-0000-4000-8000-000000000001', $1, 'missing'
           )`,
          [user.id],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it('refuses service-role completion when the actor has no verified factor', async () => {
    const user = await db.createUser({ name: 'Uploader', mfa: false });
    await expect(
      db.asService((s) =>
        s.rpc('complete_document_version', {
          p_version_id: '00000000-0000-4000-8000-000000000001',
          p_actor_user_id: user.id,
          p_mime_type: 'application/pdf',
          p_size_bytes: 1,
          p_sha256: 'a'.repeat(64),
        }),
      ),
    ).rejects.toThrow(/Not allowed/);
  });
});
