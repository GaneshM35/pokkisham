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
it('rejects bad shares atomically and preserves prior legal history', async () => {
  const id = await create();
  const set = (shares: unknown[]) =>
    db.as(owner, (s) =>
      s.rpc('set_investment_owners', { p_account: id, p_shares: JSON.stringify(shares) }),
    );
  for (const share of ['0', '99', '100.00001', 100])
    await expect(set([{ member: person, share }])).rejects.toThrow();
  await expect(
    set([
      { member: person, share: '50' },
      { member: person, share: '50' },
    ]),
  ).rejects.toThrow();
  await set([
    { member: person, share: '60' },
    { member: manager, share: '40' },
  ]);
  expect(await read(admin, id)).toHaveLength(1);
  expect(
    await db.as(owner, (s) =>
      s.query('select share_text from public.investment_account_owners where account_id=$1', [id]),
    ),
  ).toHaveLength(3);
  await expect(set([{ member: person, share: '100' }])).rejects.toThrow();
});
it('never feeds economic owners into the access registry', async () => {
  const rows = await db.root.query(
    "select 1 from pg_proc where proname='record_owner_ids' and prosrc like '%investment_holding_owners%'",
  );
  expect(rows).toEqual([]);
  await db.as(owner, (s) =>
    s.rpc('set_investment_holders', {
      p_account: account,
      p_holders: JSON.stringify([{ name: 'Synthetic holder', member: manager }]),
    }),
  );
  expect(await read(admin, account)).toEqual([]);
});
it('beneficial ownership alone cannot expose a holding or account', async () => {
  const id = await create(),
    i = await instrument();
  const [{ holding }] = await db.root.query<{ holding: string }>(
    `
 with h as (insert into public.investment_holdings(account_id,family_id,instrument_id,opened_on)
 values($1,$2,$3,'2021-01-01') returning id)
 insert into public.investment_holding_owners(account_id,family_id,holding_id,member_id,share_percent,effective_from)
 select $1,$2,id,$4,100,'2021-01-01' from h returning holding_id as holding`,
    [id, family, i, person],
  );
  await db.as(owner, (s) =>
    s.rpc('set_investment_owners', {
      p_account: id,
      p_holding: holding,
      p_shares: JSON.stringify([{ member: manager, share: '100' }]),
    }),
  );
  expect(await read(admin, id)).toEqual([]);
  expect(
    await db.as(admin, (s) =>
      s.query('select id from public.investment_holding_owners where holding_id=$1', [holding]),
    ),
  ).toEqual([]);
});
