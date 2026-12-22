import { replayInvestmentLedger } from '../../../packages/business-logic/src/investments';
import type { InvestmentEvent } from '../../../packages/shared-types/src/investments';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase, type TestUser } from './support/harness';
import {
  accept,
  invite,
  membershipIdOf,
  addUserToFamily,
  createFamily,
  memberIdOf,
  systemRoleId,
} from './support/scenario';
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
  await post(id, 'opening', {
    type: 'opening_position',
    date: '2021-01-01',
    quantity: '1',
    instrument: i,
  });
  const [row] = await db.as(owner, (s) =>
    s.query<{ id: string }>('select id from public.investment_holdings where account_id=$1', [id]),
  );
  const holding = row!.id;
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
function post(id: string, key: string, event: object, correct?: string, user = owner) {
  return db.as(user, (s) =>
    s.rpcValue<string>('post_investment_event', {
      p_account: id,
      p_key: key,
      p_event: JSON.stringify(event),
      p_correct: correct ?? null,
    }),
  );
}
const ledger = (id: string, user = owner) =>
  db.as(user, (s) => s.rpcValue<InvestmentEvent[]>('investment_ledger', { p_account: id }));
const deposit = { type: 'deposit', date: '2021-01-01', amount: '5000' };
it('posts once, protects history and rejects altered retries or unsupported precision', async () => {
  const id = await create(),
    i = await instrument();
  const key = await post(id, 'deposit', deposit);
  expect(await post(id, 'deposit', deposit)).toBe(key);
  for (const amount of ['5001', '1.00001', 5000])
    await expect(
      post(id, String(amount), { ...deposit, amount }, undefined, admin),
    ).rejects.toThrow();
  await expect(post(id, 'deposit', { ...deposit, amount: '5001' })).rejects.toThrow(/conflict/);
  for (const amount of ['1.00001', 5000])
    await expect(post(id, String(amount), { ...deposit, amount })).rejects.toThrow(/decimal/);
  const buy = {
    type: 'buy',
    instrument: i,
    date: '2021-01-01',
    quantity: '10.00000001',
    amount: '1000',
    fee: '20',
  };
  const trade = await post(id, 'buy', buy);
  expect(await ledger(id, admin)).toEqual([]);
  expect(await ledger(id)).toMatchObject([
    {},
    {
      lines: [{ quantity: '10.00000001' }, { amount: '-1020.0000' }],
      charges: [{ amount: '20.0000' }],
    },
  ]);
  await expect(post(id, 'reverse', { type: 'reversal' }, key)).rejects.toThrow(/negative/);
  await expect(post(id, 'sell', { ...buy, type: 'sell', quantity: '11' })).rejects.toThrow(
    /negative/,
  );
  await expect(post(id, 'replace', { ...buy, amount: '6000' }, trade)).rejects.toThrow(/negative/);
  expect(await ledger(id)).toHaveLength(2);
  await post(id, 'replace', { ...buy, amount: '300' }, trade);
  expect(await ledger(id)).toHaveLength(4);
  await expect(post(id, 'duplicate', { type: 'reversal' }, trade)).rejects.toThrow();
  await expect(
    db.root.query('delete from public.investment_events where id=$1', [trade]),
  ).rejects.toThrow(/immutable/);
});
it('keeps unknown cost null and exact large numbers as strings', async () => {
  const id = await create(),
    i = await instrument();
  await post(id, 'open', {
    type: 'opening_position',
    date: '2020-01-01',
    instrument: i,
    quantity: '1234567890123456.12345678',
  });
  expect(await ledger(id)).toMatchObject([
    { costStatus: 'unknown', lines: [{ amount: null, quantity: '1234567890123456.12345678' }] },
  ]);
});
it('moves FIFO fragments and independent WAC basis under dual authorization', async () => {
  const a = await create(),
    b = await create(),
    i = await instrument();
  await post(a, 'cash', deposit);
  const buy = await post(a, 'one', {
    type: 'buy',
    instrument: i,
    date: '2021-01-01',
    amount: '1000',
    quantity: '10',
  });
  await post(a, 'two', {
    type: 'buy',
    instrument: i,
    date: '2022-01-01',
    amount: '1200',
    quantity: '10',
  });
  const transfer = (user: TestUser) =>
    db.as(user, (s) =>
      s.rpcValue<string>('transfer_investment', {
        p_from: a,
        p_to: b,
        p_key: 'transfer',
        p_instrument: i,
        p_date: '2023-01-01',
        p_quantity: '12',
      }),
    );
  await expect(transfer(admin)).rejects.toThrow();
  const out = await transfer(owner);
  expect(await transfer(owner)).toBe(out);
  const dest = await ledger(b);
  expect(replayInvestmentLedger('INR', dest).holdings[0]).toMatchObject({
    quantity: '12',
    remainingCost: { value: { amount: '1320' } },
    lots: [{ cost: { value: { amount: '1000' } } }, { cost: { value: { amount: '240' } } }],
  });
  expect(replayInvestmentLedger('INR', await ledger(a)).holdings[0]).toMatchObject({
    quantity: '8',
    remainingCost: { value: { amount: '880' } },
    lots: [{ cost: { value: { amount: '960' } } }],
  });
  expect(JSON.stringify(dest)).not.toContain(a);
  expect(JSON.stringify(dest)).not.toContain(out);
  expect(dest).toMatchObject([
    {
      type: 'transfer_in',
      lines: [
        { quantity: '12.00000000', amount: expect.stringMatching(/^1320\.0+$/) },
        { acquired: '2021-01-01', quantity: '10.00000000' },
        { acquired: '2022-01-01', quantity: '2.00000000' },
      ],
    },
  ]);
  await expect(post(a, 'undo', { type: 'reversal' }, buy)).rejects.toThrow(/dependent/);
  const reverse = () =>
    db.as(owner, (s) =>
      s.rpcValue('reverse_investment_transfer', { p_from: a, p_to: b, p_out: out, p_key: 'undo' }),
    );
  expect(await reverse()).toEqual(await reverse());
  expect(await ledger(b)).toHaveLength(2);
});
it('separates family quotes from private valuations and enforces precision', async () => {
  const id = await create(),
    i = await instrument();
  const args = { p_family: family, p_date: '2021-01-01', p_value: '12.12345678', p_instrument: i };
  await db.as(owner, (s) => s.rpc('add_family_quote', args));
  await expect(db.as(owner, (s) => s.rpc('add_family_quote', args))).rejects.toThrow();
  await db.as(owner, (s) =>
    s.rpc('add_family_quote', {
      p_family: family,
      p_date: args.p_date,
      p_base: 'USD',
      p_quote: 'INR',
      p_value: '80.12345678',
    }),
  );
  const valuation = {
    p_account: id,
    p_date: args.p_date,
    p_total: '1000.0001',
    p_source: 'statement',
  };
  await db.as(owner, (s) => s.rpc('value_investment_account', valuation));
  await expect(db.as(admin, (s) => s.rpc('value_investment_account', valuation))).rejects.toThrow();
  expect(await db.as(admin, (s) => s.query('select price_text from public.market_prices'))).toEqual(
    [{ price_text: args.p_value }],
  );
  expect(
    await db.as(admin, (s) => s.query('select total_text from public.account_valuations')),
  ).toEqual([]);
  expect(
    await db.as(owner, (s) => s.query('select total_text from public.account_valuations')),
  ).toEqual([{ total_text: valuation.p_total }]);
  await expect(
    db.as(owner, (s) => s.query('select total_value from public.account_valuations')),
  ).rejects.toThrow();
});
it('denies password-only writes, unrelated families and one-sided transfers', async () => {
  const id = await create(),
    i = await instrument();
  const family2 = await createFamily(db, owner, 'Other synthetic family');
  const other = await db
    .as(owner, (s) =>
      s.rpcValue<string>('create_investment_account', {
        p_family_id: family2,
        p_name: 'Other',
        p_kind: 'demat',
        p_opened_on: '2020-01-01',
        p_currency: 'INR',
        p_owner: person,
      }),
    )
    .catch(() => null);
  expect(other).toBeNull();
  const elsewhere = await memberIdOf(db, family2, owner);
  const second = await db.as(owner, (s) =>
    s.rpcValue<string>('create_investment_account', {
      p_family_id: family2,
      p_name: 'Other',
      p_kind: 'demat',
      p_opened_on: '2020-01-01',
      p_currency: 'INR',
      p_owner: elsewhere,
    }),
  );
  const args = { p_account: id, p_key: 'k', p_event: JSON.stringify(deposit) };
  await expect(
    db.as(owner, (s) => s.rpc('post_investment_event', args), { aal: 'aal1' }),
  ).rejects.toThrow(/authenticator/i);
  await post(id, 'open', {
    type: 'opening_position',
    date: '2020-01-01',
    instrument: i,
    quantity: '5',
    amount: '100',
  });
  const transfer = {
    p_from: id,
    p_to: second,
    p_instrument: i,
    p_key: 'transfer',
    p_date: '2021-01-01',
    p_quantity: '1',
  };
  await expect(db.as(owner, (s) => s.rpc('transfer_investment', transfer))).rejects.toThrow();
  await db.as(owner, (s) =>
    s.rpc('manage_investment_account', { p_account: id, p_privacy: 'family' }),
  );
  await expect(
    db.as(admin, (s) => s.rpc('transfer_investment', { ...transfer, p_to: account })),
  ).rejects.toThrow();
  expect(await ledger(second)).toEqual([]);
  expect(await read(admin, second)).toEqual([]);
});
it('holds linked ownership pending manager confirmation and cuts off revoked logins', async () => {
  const member = await db.as(admin, (s) =>
    s.rpcValue<string>('add_family_member', {
      p_family_id: family,
      p_display_name: 'Synthetic person',
    }),
  );
  const id = await db.as(owner, (s) =>
    s.rpcValue<string>('create_investment_account', {
      p_family_id: family,
      p_name: 'Managed',
      p_kind: 'demat',
      p_opened_on: '2020-01-01',
      p_currency: 'INR',
      p_owner: member,
    }),
  );
  await post(id, 'deposit', deposit);
  const user = await db.createUser();
  const { token } = await invite(db, admin, family, user.email, await systemRoleId(db, 'member'), {
    memberId: member,
  });
  await accept(db, user, token);
  expect(await ledger(id, user)).toEqual([]);
  const args = { p_record_type: 'investment', p_record_id: id, p_member_id: member };
  await expect(db.as(admin, (s) => s.rpc('confirm_owner_access', args))).rejects.toThrow();
  await db.as(owner, (s) => s.rpc('confirm_owner_access', args));
  expect(await ledger(id, user)).toHaveLength(1);
  const membership = await membershipIdOf(db, family, user);
  await db.as(admin, (s) => s.rpc('revoke_membership', { p_membership_id: membership }));
  expect(await ledger(id, user)).toEqual([]);
});
it('copies opening shares as of the event and filters searches and aggregates', async () => {
  const id = await db.as(owner, (s) =>
    s.rpcValue<string>('create_investment_account', {
      p_family_id: family,
      p_name: 'Joint synthetic',
      p_currency: 'INR',
      p_kind: 'demat',
      p_opened_on: '2020-01-01',
      p_shares: JSON.stringify([
        { member: person, share: '75' },
        { member: manager, share: '25' },
      ]),
    }),
  );
  await db.as(owner, (s) =>
    s.rpc('set_investment_owners', {
      p_account: id,
      p_shares: JSON.stringify([{ member: person, share: '100' }]),
    }),
  );
  await post(id, 'open', {
    type: 'opening_position',
    instrument: await instrument(),
    date: '2021-01-01',
    quantity: '50',
    amount: '123',
  });
  expect(
    await db.as(owner, (s) =>
      s.query(
        'select share_text from public.investment_holding_owners where account_id=$1 order by share_text',
        [id],
      ),
    ),
  ).toEqual([{ share_text: '25.0000' }, { share_text: '75.0000' }]);
  expect(
    await db.as(admin, (s) =>
      s.query(
        "select count(*)::int as n from public.investment_accounts a join public.investment_events e on e.account_id=a.id where a.name ilike 'Joint%'",
      ),
    ),
  ).toEqual([{ n: 0 }]);
  expect(await ledger(id, admin)).toEqual([]);
});
