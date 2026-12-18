import type { Session, TestDatabase, TestUser } from './harness';

export type SystemRole = 'admin' | 'member' | 'viewer';

export async function systemRoleId(db: TestDatabase, kind: SystemRole): Promise<string> {
  const [row] = await db.root.query<{ id: string }>(
    `select id from public.roles where family_id is null and kind = $1`,
    [kind],
  );
  return row!.id;
}

export async function createFamily(
  db: TestDatabase,
  admin: TestUser,
  name = 'Test Family',
  displayName = 'Admin',
): Promise<string> {
  return db.as(admin, (s) =>
    s.rpcValue<string>('create_family', {
      p_name: name,
      p_display_name: displayName,
      p_relationship: 'Self',
    }),
  );
}

export async function invite(
  db: TestDatabase,
  inviter: TestUser,
  familyId: string,
  email: string,
  roleId: string,
  options: { memberId?: string; displayName?: string } = {},
): Promise<{ invitationId: string; token: string }> {
  const [row] = await db.as(inviter, (s) =>
    s.rpc<{ invitation_id: string; invite_token: string }>('create_invitation', {
      p_family_id: familyId,
      p_email: email,
      p_role_id: roleId,
      p_member_id: options.memberId ?? null,
      p_display_name: options.memberId ? null : (options.displayName ?? 'Invited Person'),
    }),
  );
  return { invitationId: row!.invitation_id, token: row!.invite_token };
}

export async function accept(db: TestDatabase, user: TestUser, token: string): Promise<string> {
  return db.as(user, (s) => s.rpcValue<string>('accept_invitation', { p_token: token }));
}

/** Creates a user and brings them into the family with the given role. */
export async function addUserToFamily(
  db: TestDatabase,
  admin: TestUser,
  familyId: string,
  roleId: string,
  name: string,
): Promise<{ user: TestUser; memberId: string; membershipId: string }> {
  const user = await db.createUser({ name });
  const { token } = await invite(db, admin, familyId, user.email, roleId, { displayName: name });
  await accept(db, user, token);
  const [row] = await db.root.query<{ member_id: string; id: string }>(
    `select member_id, id from public.family_memberships
     where family_id = $1 and user_id = $2 and status = 'active'`,
    [familyId, user.id],
  );
  return { user, memberId: row!.member_id, membershipId: row!.id };
}

export async function memberIdOf(
  db: TestDatabase,
  familyId: string,
  user: TestUser,
): Promise<string> {
  const [row] = await db.root.query<{ id: string }>(
    `select id from public.family_members where family_id = $1 and linked_user_id = $2`,
    [familyId, user.id],
  );
  return row!.id;
}

export async function membershipIdOf(
  db: TestDatabase,
  familyId: string,
  user: TestUser,
): Promise<string> {
  const [row] = await db.root.query<{ id: string }>(
    `select id from public.family_memberships
     where family_id = $1 and user_id = $2 and status = 'active'`,
    [familyId, user.id],
  );
  return row!.id;
}

export function ids(rows: { id: string }[]): string[] {
  return rows.map((r) => r.id).sort();
}

export type { Session };
