import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase, type TestUser } from './support/harness';
import { addUserToFamily, createFamily, memberIdOf, systemRoleId } from './support/scenario';
let db: TestDatabase,
  admin: TestUser,
  owner: TestUser,
  family: string,
  person: string,
  manager: string,
  account: string;
beforeAll(async () => {
  db = await createTestDatabase();
  admin = await db.createUser();
  family = await createFamily(db, admin);
  manager = await memberIdOf(db, family, admin);
  const member = await addUserToFamily(
    db,
    admin,
    family,
    await systemRoleId(db, 'member'),
    'Investor',
  );
  owner = member.user;
  person = member.memberId;
  account = await create();
}, 120000);
afterAll(() => db?.close());
function create() {
  return db.as(owner, (s) =>
    s.rpcValue<string>('create_investment_account', {
      p_family_id: family,
      p_name: 'Synthetic',
      p_currency: 'INR',
      p_kind: 'demat',
      p_opened_on: '2020-01-01',
      p_owner: person,
    }),
  );
}
const read = (user: TestUser, id: string, aal: 'aal1' | 'aal2' = 'aal2') =>
  db.as(user, (s) => s.query('select id from public.investment_accounts where id=$1', [id]), {
    aal,
  });
it('keeps private accounts, legal shares and audit events invisible to family administrators', async () => {
  expect(await read(owner, account)).toHaveLength(1);
  expect(await read(admin, account)).toEqual([]);
  expect(await read(owner, account, 'aal1')).toEqual([]);
  expect(
    await db.as(admin, (s) => s.query('select share_text from public.investment_account_owners')),
  ).toEqual([]);
  expect(
    await db.as(admin, (s) =>
      s.query('select id from public.audit_logs where target_id=$1', [account]),
    ),
  ).toEqual([]);
  await expect(
    db.as(admin, (s) =>
      s.rpc('manage_investment_account', { p_account: account, p_manager: manager }),
    ),
  ).rejects.toThrow();
  await expect(
    db.as(owner, (s) => s.query("update public.investment_accounts set privacy='family'")),
  ).rejects.toThrow();
});
it('applies grants and revocation through the shared access registry', async () => {
  const id = await create();
  await db.as(owner, (s) =>
    s.rpc('manage_investment_account', { p_account: id, p_privacy: 'shared' }),
  );
  await db.as(owner, (s) =>
    s.rpc('grant_record_access', {
      p_record_type: 'investment',
      p_record_id: id,
      p_grantee_member_id: manager,
    }),
  );
  expect(await read(admin, id)).toHaveLength(1);
  await db.as(owner, (s) => s.rpc('manage_investment_account', { p_account: id, p_archive: true }));
  expect(await read(admin, id)).toEqual([]);
  expect(await read(owner, id)).toHaveLength(1);
});
async function instrument() {
  const args = {
    p_name: 'Synthetic equity',
    p_class: 'indian_equity',
    p_kind: 'equity',
    p_currency: 'INR',
    p_scheme: 'test',
    p_value: crypto.randomUUID(),
    p_from: '2020-01-01',
  };
  await expect(db.as(owner, (s) => s.rpc('register_instrument', args))).rejects.toThrow();
  return db.asService((s) => s.rpcValue<string>('register_instrument', args));
}
it('requires a protected session for curated references', async () => {
  const id = await instrument();
  const query = 'select id from public.instruments where id=$1';
  expect(await db.as(owner, (s) => s.query(query, [id]))).toHaveLength(1);
  expect(await db.as(owner, (s) => s.query(query, [id]), { aal: 'aal1' })).toEqual([]);
});
