/**
 * Identity, family workspaces, invitations, memberships and roles — enforced
 * by RLS and RPCs, exercised as real `authenticated` / `anon` database roles.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './support/harness';
import {
  accept,
  addUserToFamily,
  createFamily,
  ids,
  invite,
  memberIdOf,
  membershipIdOf,
  systemRoleId,
} from './support/scenario';

let db: TestDatabase;
let adminRole: string;
let memberRole: string;
let viewerRole: string;

beforeAll(async () => {
  db = await createTestDatabase();
  adminRole = await systemRoleId(db, 'admin');
  memberRole = await systemRoleId(db, 'member');
  viewerRole = await systemRoleId(db, 'viewer');
}, 120_000);

afterAll(() => db?.close());

describe('identity and profiles', () => {
  it('creates exactly one profile per login, readable only by its owner', async () => {
    const a = await db.createUser({ name: 'Asha' });
    const b = await db.createUser({ name: 'Bala' });

    const seenByA = await db.as(a, (s) => s.query(`select id, display_name from user_profiles`));
    expect(seenByA).toEqual([{ id: a.id, display_name: 'Asha' }]);

    const updated = await db.as(a, (s) =>
      s.query(`update user_profiles set display_name = 'Hacked' where id = $1 returning id`, [
        b.id,
      ]),
    );
    expect(updated).toEqual([]);

    await db.as(a, (s) =>
      s.query(`update user_profiles set display_name = 'Asha K' where id = $1`, [a.id]),
    );
    const [profile] = await db.root.query(`select display_name from user_profiles where id = $1`, [
      a.id,
    ]);
    expect(profile).toEqual({ display_name: 'Asha K' });
  });

  it('gives anonymous callers nothing', async () => {
    await expect(db.as(null, (s) => s.query(`select * from families`))).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      db.as(null, (s) =>
        s.rpc('create_family', { p_name: 'X', p_display_name: 'X', p_relationship: null }),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it('rejects direct writes to identity tables', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    await expect(
      db.as(a, (s) => s.query(`insert into families (name) values ('Direct')`)),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(a, (s) =>
        s.query(`update family_memberships set role_id = $1 where family_id = $2`, [
          adminRole,
          familyId,
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.as(a, (s) => s.query(`delete from family_members where family_id = $1`, [familyId])),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('family workspaces', () => {
  it('makes the creator a Family Admin linked to their own person record', async () => {
    const a = await db.createUser({ name: 'Arjun' });
    const familyId = await createFamily(db, a, 'Iyer Family', 'Arjun');

    const rows = await db.as(a, (s) =>
      s.query(
        `select f.name, r.kind, fm.display_name, fm.linked_user_id
         from family_memberships m
         join families f on f.id = m.family_id
         join roles r on r.id = m.role_id
         join family_members fm on fm.id = m.member_id
         where m.family_id = $1`,
        [familyId],
      ),
    );
    expect(rows).toEqual([
      { name: 'Iyer Family', kind: 'admin', display_name: 'Arjun', linked_user_id: a.id },
    ]);
  });

  it('isolates families: outsiders see and change nothing', async () => {
    const a = await db.createUser();
    const outsider = await db.createUser();
    const familyId = await createFamily(db, a);
    await createFamily(db, outsider, 'Outsider Family');
    await invite(db, a, familyId, 'someone@example.test', memberRole);

    const seen = await db.as(outsider, async (s) => ({
      families: await s.query(`select id from families where id = $1`, [familyId]),
      members: await s.query(`select id from family_members where family_id = $1`, [familyId]),
      memberships: await s.query(`select id from family_memberships where family_id = $1`, [
        familyId,
      ]),
      invitations: await s.query(`select id from family_invitations where family_id = $1`, [
        familyId,
      ]),
      audit: await s.query(`select id from audit_logs where family_id = $1`, [familyId]),
      permissions: await s.rpcValue<string[]>('get_my_permissions', { p_family_id: familyId }),
    }));
    expect(seen).toEqual({
      families: [],
      members: [],
      memberships: [],
      invitations: [],
      audit: [],
      permissions: [],
    });

    await expect(
      db.as(outsider, (s) =>
        s.rpc('add_family_member', { p_family_id: familyId, p_display_name: 'Intruder' }),
      ),
    ).rejects.toThrow('Not allowed');
    await expect(
      db.as(outsider, (s) =>
        s.rpc('update_family', { p_family_id: familyId, p_name: 'Mine', p_base_currency: 'INR' }),
      ),
    ).rejects.toThrow('Not allowed');
    await expect(invite(db, outsider, familyId, 'friend@example.test', viewerRole)).rejects.toThrow(
      'Not allowed',
    );
  });

  it('lets only manage_family holders change workspace settings', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { user: member } = await addUserToFamily(db, a, familyId, memberRole, 'Mem');

    await expect(
      db.as(member, (s) =>
        s.rpc('update_family', { p_family_id: familyId, p_name: 'X', p_base_currency: 'INR' }),
      ),
    ).rejects.toThrow('Not allowed');

    await db.as(a, (s) =>
      s.rpc('update_family', { p_family_id: familyId, p_name: 'Renamed', p_base_currency: 'USD' }),
    );
    const [row] = await db.as(member, (s) =>
      s.query(`select name, base_currency from families where id = $1`, [familyId]),
    );
    expect(row).toEqual({ name: 'Renamed', base_currency: 'USD' });
  });
});

describe('people without a login', () => {
  it('can be added by member managers and later linked to a login, keeping the same person', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const lakshmiId = await db.as(a, (s) =>
      s.rpcValue<string>('add_family_member', {
        p_family_id: familyId,
        p_display_name: 'Lakshmi',
        p_relationship: 'Mother',
      }),
    );

    const [person] = await db.root.query(
      `select linked_user_id from family_members where id = $1`,
      [lakshmiId],
    );
    expect(person).toEqual({ linked_user_id: null });

    const lakshmi = await db.createUser({ name: 'Lakshmi' });
    const { token } = await invite(db, a, familyId, lakshmi.email, viewerRole, {
      memberId: lakshmiId,
    });
    await accept(db, lakshmi, token);

    expect(await memberIdOf(db, familyId, lakshmi)).toBe(lakshmiId);
  });

  it('cannot be added by members without manage_members', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { user: member } = await addUserToFamily(db, a, familyId, memberRole, 'Mem');
    await expect(
      db.as(member, (s) =>
        s.rpc('add_family_member', { p_family_id: familyId, p_display_name: 'Child' }),
      ),
    ).rejects.toThrow('Not allowed');
  });
});

describe('invitations', () => {
  it('stores only a hash of the single-use token', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { invitationId, token } = await invite(db, a, familyId, 'new@example.test', memberRole);

    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const [row] = await db.root.query<{ matches: boolean; plain: boolean }>(
      `select token_hash = sha256(convert_to($2, 'UTF8')) as matches,
              position(convert_to($2, 'UTF8') in token_hash) > 0 as plain
       from family_invitations where id = $1`,
      [invitationId, token],
    );
    expect(row).toEqual({ matches: true, plain: false });
  });

  it('previews an invitation without revealing the invited email', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a, 'Preview Family', 'Arjun');
    const invitee = await db.createUser();
    const other = await db.createUser();
    const { token } = await invite(db, a, familyId, invitee.email, viewerRole);

    const [forInvitee] = await db.as(invitee, (s) => s.rpc('get_invitation', { p_token: token }));
    expect(forInvitee).toMatchObject({
      family_name: 'Preview Family',
      role_name: 'Viewer',
      invited_by_name: 'Arjun',
      status: 'pending',
      email_matches: true,
    });
    expect(Object.keys(forInvitee!)).not.toContain('email');

    const [forOther] = await db.as(other, (s) => s.rpc('get_invitation', { p_token: token }));
    expect(forOther).toMatchObject({ email_matches: false });

    const unknown = await db.as(other, (s) => s.rpc('get_invitation', { p_token: 'nope' }));
    expect(unknown).toEqual([]);
  });

  it('must be accepted by the invited, confirmed email address', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const unconfirmed = await db.createUser({ confirmed: false });
    const stranger = await db.createUser();

    const first = await invite(db, a, familyId, unconfirmed.email, memberRole);
    await expect(accept(db, unconfirmed, first.token)).rejects.toThrow(/Confirm your email/);
    await expect(accept(db, stranger, first.token)).rejects.toThrow(/different email/);
  });

  it('matches the invited email case-insensitively', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const invitee = await db.createUser({ email: 'mixed.case@example.test' });
    const { token } = await invite(db, a, familyId, '  Mixed.Case@Example.TEST ', viewerRole);
    await expect(accept(db, invitee, token)).resolves.toBe(familyId);
  });

  it('cannot be reused, used after expiry, or used after being cancelled', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);

    const used = await db.createUser();
    const usedInvite = await invite(db, a, familyId, used.email, viewerRole);
    await accept(db, used, usedInvite.token);
    await expect(accept(db, used, usedInvite.token)).rejects.toThrow(/already been used/);

    const late = await db.createUser();
    const lateInvite = await invite(db, a, familyId, late.email, viewerRole);
    await db.root.query(
      `update family_invitations set expires_at = now() - interval '1 minute' where id = $1`,
      [lateInvite.invitationId],
    );
    await expect(accept(db, late, lateInvite.token)).rejects.toThrow(/expired/);

    const cancelled = await db.createUser();
    const cancelledInvite = await invite(db, a, familyId, cancelled.email, viewerRole);
    await db.as(a, (s) =>
      s.rpc('revoke_invitation', { p_invitation_id: cancelledInvite.invitationId }),
    );
    await expect(accept(db, cancelled, cancelledInvite.token)).rejects.toThrow(/cancelled/);
  });

  it('replaces an older pending invitation for the same email', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const invitee = await db.createUser();
    const older = await invite(db, a, familyId, invitee.email, viewerRole);
    const newer = await invite(db, a, familyId, invitee.email, memberRole);

    await expect(accept(db, invitee, older.token)).rejects.toThrow(/cancelled/);
    await accept(db, invitee, newer.token);
    const [row] = await db.root.query(
      `select r.kind from family_memberships m join roles r on r.id = m.role_id
       where m.family_id = $1 and m.user_id = $2`,
      [familyId, invitee.id],
    );
    expect(row).toEqual({ kind: 'member' });
  });

  it('never leaves two pending invitations for one address', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    await invite(db, a, familyId, 'twice@example.test', viewerRole);
    const latest = await invite(db, a, familyId, ' TWICE@example.test ', memberRole);
    const pending = await db.root.query<{ id: string }>(
      `select id from family_invitations
       where family_id = $1 and email = 'twice@example.test' and accepted_at is null and revoked_at is null`,
      [familyId],
    );
    expect(pending).toEqual([{ id: latest.invitationId }]);

    // The database itself refuses a second pending row, whatever writes it.
    await expect(
      db.root.query(
        `insert into family_invitations (family_id, email, role_id, new_member_display_name, token_hash, expires_at)
         values ($1, 'twice@example.test', $2, 'Dup', sha256('dup'::bytea), now() + interval '1 day')`,
        [familyId, viewerRole],
      ),
    ).rejects.toThrow(/family_invitations_pending_key/);
  });

  it('cannot cancel an invitation that has already been accepted', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const invitee = await db.createUser();
    const { invitationId, token } = await invite(db, a, familyId, invitee.email, viewerRole);
    await accept(db, invitee, token);
    await expect(
      db.as(a, (s) => s.rpc('revoke_invitation', { p_invitation_id: invitationId })),
    ).rejects.toThrow('Not allowed');
    const [row] = await db.root.query<{ revoked: boolean }>(
      `select revoked_at is not null as revoked from family_invitations where id = $1`,
      [invitationId],
    );
    expect(row).toEqual({ revoked: false });
  });

  it('is visible only to members who can manage members', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { user: member } = await addUserToFamily(db, a, familyId, memberRole, 'Mem');
    await invite(db, a, familyId, 'pending@example.test', viewerRole);

    const forAdmin = await db.as(a, (s) =>
      s.query(`select email from family_invitations where accepted_at is null`),
    );
    expect(forAdmin).toEqual([{ email: 'pending@example.test' }]);
    const forMember = await db.as(member, (s) => s.query(`select id from family_invitations`));
    expect(forMember).toEqual([]);
    await expect(
      db.as(a, (s) => s.query(`select token_hash from family_invitations`)),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('role assignment and escalation', () => {
  it('stops members from inviting or changing roles', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { user: member } = await addUserToFamily(db, a, familyId, memberRole, 'Mem');
    const { membershipId: viewerMembership } = await addUserToFamily(
      db,
      a,
      familyId,
      viewerRole,
      'View',
    );

    await expect(invite(db, member, familyId, 'x@example.test', viewerRole)).rejects.toThrow(
      'Not allowed',
    );
    await expect(
      db.as(member, (s) =>
        s.rpc('change_member_role', { p_membership_id: viewerMembership, p_role_id: adminRole }),
      ),
    ).rejects.toThrow('Not allowed');
  });

  it('never lets anyone change their own role', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const mine = await membershipIdOf(db, familyId, a);
    await expect(
      db.as(a, (s) =>
        s.rpc('change_member_role', { p_membership_id: mine, p_role_id: viewerRole }),
      ),
    ).rejects.toThrow(/your own role/);
  });

  it('limits a delegated member manager to roles within their own permissions', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const managerRole = await db.as(a, (s) =>
      s.rpcValue<string>('create_custom_role', {
        p_family_id: familyId,
        p_name: 'Membership manager',
        p_permissions: ['manage_members', 'view'],
      }),
    );
    const { user: manager } = await addUserToFamily(db, a, familyId, managerRole, 'Manager');
    const { membershipId: adminMembership } = await addUserToFamily(
      db,
      a,
      familyId,
      adminRole,
      'Second admin',
    );

    await expect(invite(db, manager, familyId, 'm@example.test', memberRole)).rejects.toThrow(
      /more access than your own/,
    );
    await expect(invite(db, manager, familyId, 'v@example.test', viewerRole)).resolves.toBeTruthy();
    await expect(
      db.as(manager, (s) => s.rpc('revoke_membership', { p_membership_id: adminMembership })),
    ).rejects.toThrow(/more access than your own/);
  });

  it('stops a delegated member manager cancelling invitations with more access', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const managerRole = await db.as(a, (s) =>
      s.rpcValue<string>('create_custom_role', {
        p_family_id: familyId,
        p_name: 'Membership manager',
        p_permissions: ['manage_members', 'view'],
      }),
    );
    const { user: manager } = await addUserToFamily(db, a, familyId, managerRole, 'Manager');
    const adminInvite = await invite(db, a, familyId, 'new-admin@example.test', adminRole);

    await expect(
      db.as(manager, (s) =>
        s.rpc('revoke_invitation', { p_invitation_id: adminInvite.invitationId }),
      ),
    ).rejects.toThrow(/more access than your own/);
    // Re-inviting the same email would cancel it too.
    await expect(
      invite(db, manager, familyId, 'new-admin@example.test', viewerRole),
    ).rejects.toThrow(/more access than your own/);
    const stillPending = await db.root.query(
      `select 1 from family_invitations where id = $1 and revoked_at is null`,
      [adminInvite.invitationId],
    );
    expect(stillPending).toHaveLength(1);

    const own = await invite(db, manager, familyId, 'viewer@example.test', viewerRole);
    await expect(
      db.as(manager, (s) => s.rpc('revoke_invitation', { p_invitation_id: own.invitationId })),
    ).resolves.toBeDefined();
  });

  it('only lets role managers create custom roles within their own permissions', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const roleManagerRole = await db.as(a, (s) =>
      s.rpcValue<string>('create_custom_role', {
        p_family_id: familyId,
        p_name: 'Role manager',
        p_permissions: ['manage_roles', 'view'],
      }),
    );
    const { user: roleManager } = await addUserToFamily(db, a, familyId, roleManagerRole, 'Roles');

    await expect(
      db.as(roleManager, (s) =>
        s.rpc('create_custom_role', {
          p_family_id: familyId,
          p_name: 'Sneaky',
          p_permissions: ['view', 'export'],
        }),
      ),
    ).rejects.toThrow(/permissions you do not have/);
    await expect(
      db.as(roleManager, (s) =>
        s.rpc('update_custom_role', {
          p_role_id: roleManagerRole,
          p_name: 'Role manager',
          p_permissions: ['manage_roles', 'view'],
        }),
      ),
    ).rejects.toThrow(/role you hold/);
    await expect(
      db.as(roleManager, (s) =>
        s.rpc('create_custom_role', {
          p_family_id: familyId,
          p_name: 'Bogus',
          p_permissions: ['superuser'],
        }),
      ),
    ).rejects.toThrow(/Unknown permission/);
  });

  it('keeps at least one Family Admin', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    await expect(db.as(a, (s) => s.rpc('leave_family', { p_family_id: familyId }))).rejects.toThrow(
      /someone else a Family Admin/,
    );

    const { user: b, membershipId: bMembership } = await addUserToFamily(
      db,
      a,
      familyId,
      adminRole,
      'B',
    );
    await db.as(a, (s) => s.rpc('leave_family', { p_family_id: familyId }));
    await expect(
      db.as(b, (s) =>
        s.rpc('change_member_role', { p_membership_id: bMembership, p_role_id: viewerRole }),
      ),
    ).rejects.toThrow(/your own role/);
    await expect(db.as(b, (s) => s.rpc('leave_family', { p_family_id: familyId }))).rejects.toThrow(
      /someone else a Family Admin/,
    );
  });
});

describe('revoking access', () => {
  it('removes access immediately but keeps the person and membership history', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const {
      user: b,
      memberId,
      membershipId,
    } = await addUserToFamily(db, a, familyId, memberRole, 'Bala');

    await db.as(a, (s) => s.rpc('revoke_membership', { p_membership_id: membershipId }));

    const seenByB = await db.as(b, async (s) => ({
      families: await s.query(`select id from families`),
      members: await s.query(`select id from family_members`),
      permissions: await s.rpcValue<string[]>('get_my_permissions', { p_family_id: familyId }),
      ownMemberships: await s.query(`select status from family_memberships`),
    }));
    expect(seenByB).toEqual({
      families: [],
      members: [],
      permissions: [],
      ownMemberships: [{ status: 'revoked' }],
    });

    const [person] = await db.root.query(
      `select display_name, linked_user_id from family_members where id = $1`,
      [memberId],
    );
    expect(person).toEqual({ display_name: 'Bala', linked_user_id: b.id });

    await expect(
      db.as(b, (s) => s.rpc('add_family_member', { p_family_id: familyId, p_display_name: 'X' })),
    ).rejects.toThrow('Not allowed');
  });

  it('lets the login that revoked a member be deleted, and keeps the revocation', async () => {
    const admin = await db.createUser();
    const familyId = await createFamily(db, admin);
    const { membershipId } = await addUserToFamily(db, admin, familyId, memberRole, 'Bala');
    await db.as(admin, (s) => s.rpc('revoke_membership', { p_membership_id: membershipId }));

    await db.root.query(`delete from auth.users where id = $1`, [admin.id]);

    const [row] = await db.root.query<{
      status: string;
      revoked_by_user_id: string | null;
    }>(`select status, revoked_by_user_id from family_memberships where id = $1`, [membershipId]);
    expect(row).toEqual({ status: 'revoked', revoked_by_user_id: null });

    await expect(
      db.root.query(`update family_memberships set status = 'active' where id = $1`, [
        membershipId,
      ]),
    ).rejects.toThrow(/cannot be changed/);
  });

  it('reconnects a rejoining user to the same person record', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const {
      user: b,
      memberId,
      membershipId,
    } = await addUserToFamily(db, a, familyId, memberRole, 'Bala');
    await db.as(a, (s) => s.rpc('revoke_membership', { p_membership_id: membershipId }));

    const { token } = await invite(db, a, familyId, b.email, viewerRole, {
      displayName: 'A new name',
    });
    await accept(db, b, token);

    expect(await memberIdOf(db, familyId, b)).toBe(memberId);
    const people = await db.root.query(`select id from family_members where linked_user_id = $1`, [
      b.id,
    ]);
    expect(people).toHaveLength(1);
  });

  it('never re-links a person to a different login', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { memberId, membershipId } = await addUserToFamily(db, a, familyId, memberRole, 'Priya');
    await db.as(a, (s) => s.rpc('revoke_membership', { p_membership_id: membershipId }));

    const impostor = await db.createUser();
    await expect(invite(db, a, familyId, impostor.email, memberRole, { memberId })).rejects.toThrow(
      /linked to a different account/,
    );

    await expect(
      db.root.query(`update family_members set linked_user_id = $1 where id = $2`, [
        impostor.id,
        memberId,
      ]),
    ).rejects.toThrow(/already linked to a different login/);
  });
});

describe('multiple family memberships', () => {
  it('uses one login and one profile, with a separate person and role per family', async () => {
    const parent = await db.createUser({ name: 'Parent' });
    const child = await db.createUser({ name: 'Child' });
    const parentsFamily = await createFamily(db, parent, "Parents' family");
    const ownHousehold = await createFamily(db, child, 'Own household', 'Me');
    const { token } = await invite(db, parent, parentsFamily, child.email, memberRole, {
      displayName: 'Son',
    });
    await accept(db, child, token);

    const profiles = await db.root.query(`select id from user_profiles where id = $1`, [child.id]);
    expect(profiles).toHaveLength(1);
    const users = await db.root.query(`select id from auth.users where email = $1`, [child.email]);
    expect(users).toHaveLength(1);

    const memberships = await db.as(child, (s) =>
      s.query<{ family_id: string; kind: string; display_name: string; member_id: string }>(
        `select m.family_id, r.kind, fm.display_name, m.member_id
         from family_memberships m
         join roles r on r.id = m.role_id
         join family_members fm on fm.id = m.member_id
         where m.user_id = auth.uid() order by r.kind`,
      ),
    );
    expect(
      memberships.map(({ family_id, kind, display_name }) => ({ family_id, kind, display_name })),
    ).toEqual([
      { family_id: ownHousehold, kind: 'admin', display_name: 'Me' },
      { family_id: parentsFamily, kind: 'member', display_name: 'Son' },
    ]);
    expect(memberships[0]!.member_id).not.toBe(memberships[1]!.member_id);

    // Admin in one family confers nothing in the other.
    await expect(invite(db, child, parentsFamily, 'x@example.test', viewerRole)).rejects.toThrow(
      'Not allowed',
    );
    // And the parent has no access to the child's household.
    const seen = await db.as(parent, (s) =>
      s.query(`select id from families where id = $1`, [ownHousehold]),
    );
    expect(seen).toEqual([]);
  });

  it('revoking one family membership leaves the other intact', async () => {
    const parent = await db.createUser();
    const child = await db.createUser();
    const parentsFamily = await createFamily(db, parent);
    const ownHousehold = await createFamily(db, child);
    const { token } = await invite(db, parent, parentsFamily, child.email, memberRole);
    await accept(db, child, token);

    const membership = await membershipIdOf(db, parentsFamily, child);
    await db.as(parent, (s) => s.rpc('revoke_membership', { p_membership_id: membership }));

    const families = await db.as(child, (s) => s.query<{ id: string }>(`select id from families`));
    expect(ids(families)).toEqual([ownHousehold]);
  });
});

describe('audit log', () => {
  it('records administrative actions without personal details', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { membershipId } = await addUserToFamily(db, a, familyId, memberRole, 'Bala');
    await db.as(a, (s) =>
      s.rpc('change_member_role', { p_membership_id: membershipId, p_role_id: viewerRole }),
    );
    await db.as(a, (s) => s.rpc('revoke_membership', { p_membership_id: membershipId }));

    const actions = await db.as(a, (s) =>
      s.query<{ action: string; metadata: unknown }>(
        `select action, metadata from audit_logs where family_id = $1 order by id`,
        [familyId],
      ),
    );
    expect(actions.map((r) => r.action)).toEqual([
      'family.created',
      'membership.joined',
      'invitation.created',
      'membership.joined',
      'membership.role_changed',
      'membership.revoked',
    ]);
    expect(JSON.stringify(actions)).not.toMatch(/@|Bala/);
  });

  it('is readable only with view_audit_log (plus each actor’s own entries)', async () => {
    const a = await db.createUser();
    const familyId = await createFamily(db, a);
    const { user: member } = await addUserToFamily(db, a, familyId, memberRole, 'Mem');

    const forMember = await db.as(member, (s) =>
      s.query<{ action: string }>(`select action from audit_logs where family_id = $1`, [familyId]),
    );
    expect(forMember.map((r) => r.action)).toEqual(['membership.joined']);

    await expect(
      db.as(member, (s) => s.query(`insert into audit_logs (action) values ('fake.entry')`)),
    ).rejects.toThrow(/permission denied/);
  });
});
