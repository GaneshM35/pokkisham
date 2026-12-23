import { readFileSync } from 'node:fs';
import { apportion, dec } from '../../../packages/business-logic/src/index';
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

it('reserves an execution for the entire chain and rolls back every failed correction', async () => {
  const a = await create(),
    i = await instrument();
  const buy = {
    type: 'buy',
    instrument: i,
    quantity: '10',
    price: '100',
    date: '2021-01-02',
    amount: '1000',
    reference: 'EXEC-A',
  };
  const b = { ...buy, quantity: '5', amount: '500', reference: 'EXEC-B' };
  await post(a, 'fund', { ...deposit, amount: '10000' });
  const one = await post(a, 'one', buy);
  const two = await post(a, 'two', b);
  const initial = await ledger(a);
  const firstLot = initial.find((e) => e.id === one)!.lines[0]!.id;
  const holding = initial.find((e) => e.id === two)!.lines[0]!.holding!;
  await db.as(owner, (s) =>
    s.rpc('set_investment_owners', {
      p_account: a,
      p_holding: holding,
      p_shares: JSON.stringify([
        { member: person, share: '60' },
        { member: manager, share: '40' },
      ]),
    }),
  );
  async function check(
    cash: string,
    units: string,
    cost: string,
    wac: string,
    realized: string,
    exposure: string,
  ) {
    const snapshot = replayInvestmentLedger(
      'INR',
      await ledger(a),
      new Map([[holding, { currency: 'INR', amount: '100' }]]),
    );
    expect(snapshot.cash.amount).toBe(cash);
    expect(snapshot.holdings).toHaveLength(1);
    const h = snapshot.holdings[0]!;
    expect(h.quantity).toBe(units);
    expect(h.remainingCost.value?.amount).toBe(cost);
    expect(dec(h.remainingCost.value!.amount).div(h.quantity).toFixed()).toBe(wac);
    expect(h.realized.value?.amount).toBe(realized);
    const shares = await db.as(owner, (s) =>
      s.query<{ memberId: string; sharePercent: string }>(
        'select member_id as "memberId",share_text as "sharePercent" from public.investment_holding_owners where holding_id=$1 and effective_to is null',
        [holding],
      ),
    );
    expect(apportion(h.currentValue.value!, shares, person).amount).toBe(exposure);
    expect(await read(admin, a)).toEqual([]);
    return h.lots;
  }
  const baseline = await check('8500', '15', '1500', '100', '0', '900');
  const audits = () =>
    db.root.query('select count(*)::int n from public.audit_logs where target_id=$1', [a]);
  const before = await audits();
  await expect(post(a, 'overlap', buy)).rejects.toMatchObject({ code: '23505' });
  await expect(post(a, 'collision', buy, two)).rejects.toMatchObject({ code: '23505' });
  await expect(post(a, 'remove', { ...b, reference: undefined }, two)).rejects.toThrow(/reference/);
  await expect(post(a, 'bad', { ...b, reference: 'NEW', amount: '99999' }, two)).rejects.toThrow(
    /negative/,
  );
  expect(await ledger(a)).toEqual(initial);
  expect(await audits()).toEqual(before);
  expect(await check('8500', '15', '1500', '100', '0', '900')).toEqual(baseline);
  const change = { ...b, price: '130', amount: '650' };
  const fixed = await post(a, 'fix', change, two);
  expect(await post(a, 'fix', change, two)).toBe(fixed);
  await expect(post(a, 'fix', { ...change, amount: '700' }, two)).rejects.toThrow(/conflict/);
  await expect(post(a, 'other-fix', change, two)).rejects.toThrow();
  expect(await check('8350', '15', '1650', '110', '0', '900')).toMatchObject([
    { id: firstLot },
    { cost: { value: { amount: '650' } } },
  ]);
  const renamed = await post(a, 'rename', { ...change, reference: 'NEW' }, fixed);
  await expect(
    post(a, 'overlapping-period', { ...change, reference: 'NEW' }),
  ).rejects.toMatchObject({ code: '23505' });
  await expect(
    post(a, 'rename-collision', { ...buy, reference: 'NEW' }, one),
  ).rejects.toMatchObject({ code: '23505' });
  const latest = await post(a, 'again', change, renamed);
  const newest = (await ledger(a)).find((e) => e.id === latest)!.lines[0]!.id;
  expect(await check('8350', '15', '1650', '110', '0', '900')).toMatchObject([
    { id: firstLot },
    { id: newest },
  ]);
  const sale = await post(a, 'sale', {
    type: 'sell',
    date: '2021-01-03',
    instrument: i,
    quantity: '12',
    amount: '1800',
    fee: '10',
    reference: 'SALE',
  });
  expect(await check('10140', '3', '330', '110', '470', '180')).toMatchObject([
    { id: newest, quantity: '3', cost: { value: { amount: '390' } } },
  ]);
  await post(a, 'undo-sale', { type: 'reversal' }, sale);
  await expect(post(a, 'reuse', { ...buy, reference: 'SALE' })).rejects.toMatchObject({
    code: '23505',
  });
  await post(a, 'undo', { type: 'reversal' }, latest);
  for (const reference of ['NEW', 'EXEC-B'])
    await expect(post(a, 'reuse-' + reference, { ...buy, reference })).rejects.toMatchObject({
      code: '23505',
    });
  expect(await check('9000', '10', '1000', '100', '0', '600')).toEqual([baseline[0]]);
});
it('separates missing identities, malformed input, accounts and retries', async () => {
  const a = await create(),
    b = await create();
  for (const [index, reference] of [
    null,
    true,
    123,
    {},
    [],
    '',
    '  ',
    ' X',
    'X ',
    'X\n',
    'A'.repeat(129),
  ].entries()) {
    await expect(post(a, 'invalid-' + index, { ...deposit, reference })).rejects.toThrow(
      /reference/,
    );
  }
  expect(await ledger(a)).toEqual([]);
  await post(a, 'unidentified-1', deposit);
  await post(a, 'unidentified-2', deposit);
  const identified = { ...deposit, reference: 'NSE:synthetic/2021.01-1' };
  for (const id of [a, b]) {
    const event = await post(id, 'same-key', identified);
    expect(await post(id, 'same-key', identified)).toEqual(event);
  }
  expect(replayInvestmentLedger('INR', await ledger(a)).cash.amount).toBe('15000');
  expect(replayInvestmentLedger('INR', await ledger(b)).cash.amount).toBe('5000');
  await expect(
    db.as(owner, (s) => s.query('select * from private.investment_execution_claims')),
  ).rejects.toThrow();
  await expect(
    db.root.query(
      'update private.investment_execution_claims set external_reference=$1 where account_id=$2',
      ['OTHER', a],
    ),
  ).rejects.toThrow(/immutable/);
});
it.each(['deposit', 'withdrawal', 'opening_position', 'buy', 'sell'])(
  'enforces the same reference namespace for %s replacements',
  async (type) => {
    const a = await create(),
      i = await instrument();
    await post(a, 'cash', { ...deposit, reference: 'RESERVED' });
    if (type === 'sell')
      await post(a, 'open', {
        type: 'opening_position',
        instrument: i,
        quantity: '2',
        date: '2021-01-01',
      });
    const e = {
      type,
      date: '2021-01-02',
      reference: 'ORIGINAL',
      amount: '100',
      ...(['deposit', 'withdrawal'].includes(type) ? {} : { instrument: i, quantity: '1' }),
    };
    const target = await post(a, 'target', e);
    const before = await ledger(a);
    await expect(
      post(a, 'collision', { ...e, reference: 'RESERVED' }, target),
    ).rejects.toMatchObject({ code: '23505' });
    expect(await ledger(a)).toEqual(before);
    await post(a, 'legitimate', e, target);
    expect(replayInvestmentLedger('INR', await ledger(a))).toMatchObject({
      cash: replayInvestmentLedger('INR', before).cash,
    });
  },
);
it('rejects untrusted corrections before checking execution references', async () => {
  const a = await create(),
    outsider = await db.createUser();
  await createFamily(db, outsider, 'Other');
  const e = { ...deposit, reference: 'PRIVATE' };
  const target = await post(a, 'initial', e);
  const args = { p_account: a, p_key: 'fix', p_event: JSON.stringify(e), p_correct: target };
  const before = await ledger(a);
  for (const u of [admin, outsider])
    await expect(db.as(u, (s) => s.rpc('post_investment_event', args))).rejects.toMatchObject({
      code: '42501',
    });
  await expect(
    db.as(owner, (s) => s.rpc('post_investment_event', args), { aal: 'aal1' }),
  ).rejects.toThrow(/authenticator/i);
  const other = await create();
  await expect(post(other, 'other', e, target)).rejects.toThrow();
  await db.root.query("update auth.mfa_factors set status='unverified' where user_id=$1", [
    owner.id,
  ]);
  try {
    await expect(db.as(owner, (s) => s.rpc('post_investment_event', args))).rejects.toThrow(
      /authenticator/i,
    );
    expect(await ledger(a)).toEqual([]);
  } finally {
    await db.root.query("update auth.mfa_factors set status='verified' where user_id=$1", [
      owner.id,
    ]);
  }
  expect(await ledger(a)).toEqual(before);
});
it('reconciles the populated synthetic ledger with the pre/post deployment read-only audit', async () => {
  const sql = readFileSync(new URL('../hosted/ledger-integrity.sql', import.meta.url), 'utf8');
  const [audit] = await db.root.query(sql);
  expect(audit).toMatchObject({ failures: 0, issues: {} });
});

it('requires a fresh grant after a private interval and preserves the previous audit', async () => {
  const id = await create();
  const privacy = (p_privacy: string) =>
    db.as(owner, (s) => s.rpc('manage_investment_account', { p_account: id, p_privacy }));
  const grant = () =>
    db.as(owner, (s) =>
      s.rpcValue<string>('grant_record_access', {
        p_record_type: 'investment',
        p_record_id: id,
        p_grantee_member_id: manager,
      }),
    );
  await privacy('shared');
  const first = await grant();
  expect(await read(admin, id)).toHaveLength(1);
  await privacy('private');
  await expect(grant()).rejects.toThrow();
  await privacy('shared');
  expect(await read(admin, id)).toEqual([]);
  expect(await grant()).not.toBe(first);
  expect(await read(admin, id)).toHaveLength(1);
  expect(
    await db.root.query(
      'select id from public.record_access_grants where id=$1 and revoked_at is not null',
      [first],
    ),
  ).toHaveLength(1);
  expect(
    await db.root.query(
      "select id from public.audit_logs where target_id=$1 and action='record_access.granted'",
      [id],
    ),
  ).toHaveLength(2);
});

it('versions family NSE and BSE listings under one instrument with protected reads', async () => {
  const args = {
    p_family: family,
    p_name: 'Synthetic ETF',
    p_kind: 'etf',
    p_isin: 'INF000000001',
    p_nse: 'SYN',
    p_bse: '123456',
    p_from: '2020-01-01',
  };
  const save = (params: typeof args & { p_instrument?: string }) =>
    db.as(owner, (s) => s.rpcValue<string>('save_indian_listing', params));
  const id = await save(args);
  await expect(save(args)).rejects.toThrow();
  expect(await save({ ...args, p_instrument: id, p_from: '2021-01-01', p_nse: 'NEW' })).toBe(id);
  const q = 'select id from public.indian_listings where instrument_id=$1';
  expect(await db.as(owner, (s) => s.query(q, [id]))).toHaveLength(2);
  expect(await db.as(owner, (s) => s.query(q, [id]), { aal: 'aal1' })).toEqual([]);
  const stranger = await db.createUser(),
    f = await createFamily(db, stranger);
  expect(await db.as(stranger, (s) => s.query(q, [id]))).toEqual([]);
  await expect(
    db.as(stranger, (s) =>
      s.rpc('add_family_quote', {
        p_family: f,
        p_instrument: id,
        p_date: '2022-01-01',
        p_value: '100',
      }),
    ),
  ).rejects.toThrow();
});
it('settles classified charges exactly once in WAC, FIFO and proceeds', async () => {
  const a = await create(),
    i = await instrument();
  await post(a, 'fund', deposit);
  const buy = {
    type: 'buy',
    date: '2021-01-02',
    instrument: i,
    quantity: '10',
    amount: '1000',
    delivery: true,
    charges: { brokerage: '8', gst: '1.50', stt: '0.5' },
    reference: 'BUY',
  };
  for (const patch of [
    { fee: '1' },
    { charges: { invented: '1' } },
    { delivery: false },
    { price: '0' },
  ])
    await expect(post(a, 'bad', { ...buy, ...patch })).rejects.toThrow();
  const first = await post(a, 'buy', buy);
  expect(await post(a, 'buy', buy)).toBe(first);
  await post(a, 'sell', {
    ...buy,
    type: 'sell',
    quantity: '5',
    amount: '600',
    reference: 'SELL',
    charges: { sebi: '1', stamp: '1', exchange: '1', other: '2' },
  });
  const result = replayInvestmentLedger('INR', await ledger(a));
  expect(result.cash.amount).toBe('4585');
  expect(result.holdings[0]).toMatchObject({
    remainingCost: { value: { amount: '505' } },
    realized: { value: { amount: '90' } },
    lots: [{ cost: { value: { amount: '505' } } }],
  });
});
it('replays exact actions, paid rights and net income with independent bonus lots', async () => {
  const a = await create(),
    instrumentId = await instrument();
  await post(a, 'fund', deposit);
  const base = { date: '2021-01-02', instrument: instrumentId };
  await post(a, 'buy', { ...base, type: 'buy', quantity: '10', amount: '1000' });
  const split = { ...base, type: 'split', numerator: '2', denominator: '1', reference: 'S' };
  await post(a, 'split', split);
  await expect(post(a, 'duplicate', { ...split, reference: 'S2' })).rejects.toThrow();
  await expect(
    post(a, 'fraction', { ...split, date: '2021-01-03', denominator: '3', reference: 'F' }),
  ).rejects.toThrow();
  await post(a, 'reverse', {
    ...split,
    date: '2021-01-03',
    numerator: '1',
    denominator: '2',
    reference: 'R',
  });
  await post(a, 'bonus', {
    ...split,
    type: 'bonus',
    date: '2021-01-04',
    numerator: '1',
    reference: 'B',
  });
  await post(a, 'rights', {
    ...base,
    type: 'rights',
    date: '2021-01-05',
    quantity: '2',
    amount: '100',
    reference: 'P',
  });
  const div = {
    ...base,
    type: 'dividend',
    date: '2021-01-06',
    amount: '120',
    withholding: '10',
    deductions: '2',
    reference: 'D',
  };
  const dividend = await post(a, 'income', div);
  await expect(post(a, 'again', div)).rejects.toThrow();
  const snapshot = replayInvestmentLedger('INR', await ledger(a));
  expect(snapshot).toMatchObject({
    cash: { amount: '4008' },
    income: { amount: '108' },
    grossIncome: { amount: '120' },
    holdings: [
      {
        quantity: '22',
        remainingCost: { value: { amount: '1100' } },
        lots: [
          { quantity: '10' },
          { quantity: '10', acquired: '2021-01-04', cost: { value: { amount: '0' } } },
          { quantity: '2' },
        ],
      },
    ],
  });
  await post(a, 'undo-dividend', { type: 'reversal' }, dividend);
  expect(replayInvestmentLedger('INR', await ledger(a)).income.amount).toBe('0');
  const audit = readFileSync(new URL('../hosted/ledger-integrity.sql', import.meta.url), 'utf8');
  expect((await db.root.query(audit))[0]).toMatchObject({ failures: 0 });
});

it('conserves family basis through a split, bonus, transfer and complete disposal', async () => {
  const a = await create(),
    b = await create(),
    i = await instrument();
  const base = { instrument: i, date: '2021-01-01' };
  await post(a, 'opening', {
    ...base,
    type: 'opening_position',
    quantity: '5',
    amount: '500',
    acquired: '2019-02-01',
    reference: 'O',
  });
  const split = { ...base, type: 'split', numerator: '2', denominator: '1', reference: 'S' };
  await post(a, 'split', split);
  const bonus = { ...split, type: 'bonus', date: '2021-02-01', numerator: '1', reference: 'B' };
  await expect(post(a, 'bad', { ...bonus, reference: 'O' })).rejects.toThrow();
  await post(a, 'bonus', bonus);
  await db.as(owner, (s) =>
    s.rpc('transfer_investment', {
      p_from: a,
      p_to: b,
      p_instrument: i,
      p_key: 'X',
      p_quantity: '12',
      p_date: '2021-03-01',
    }),
  );
  const result = async (id: string) => replayInvestmentLedger('INR', await ledger(id));
  expect((await result(a)).holdings[0]).toMatchObject({
    quantity: '8',
    remainingCost: { value: { amount: '200' } },
  });
  expect((await result(b)).holdings[0]).toMatchObject({
    quantity: '12',
    remainingCost: { value: { amount: '300' } },
    lots: [
      { quantity: '10', acquired: '2019-02-01' },
      { quantity: '2', acquired: '2021-02-01', cost: { value: { amount: '0' } } },
    ],
  });
  await post(b, 'sell', {
    ...base,
    type: 'sell',
    date: '2021-03-02',
    amount: '600',
    quantity: '12',
    charges: { stt: '5' },
  });
  expect(await result(b)).toMatchObject({
    cash: { amount: '595' },
    holdings: [{ quantity: '0', lots: [], realized: { value: { amount: '295' } } }],
  });
});
it('rejects backdated invalidations and replays dividend corrections atomically', async () => {
  const a = await create(),
    i = await instrument();
  const base = { instrument: i, date: '2021-01-01' };
  await post(a, 'open', { ...base, type: 'opening_position', quantity: '6' });
  const split = {
    ...base,
    type: 'split',
    numerator: '2',
    denominator: '1',
    reference: 'S',
    date: '2022-01-01',
  };
  await post(a, 'split', split);
  await expect(
    post(a, 'past', { ...base, type: 'sell', quantity: '1', amount: '10' }),
  ).rejects.toThrow();
  const dividend = {
    ...base,
    type: 'dividend',
    amount: '100',
    withholding: '10',
    reference: 'D',
    date: '2022-02-01',
  };
  const id = await post(a, 'div', dividend);
  await expect(post(a, 'wrong', { ...dividend, withholding: '101' }, id)).rejects.toThrow();
  await post(a, 'fix', { ...dividend, withholding: '5' }, id);
  const result = replayInvestmentLedger('INR', await ledger(a));
  expect(result.income.amount).toBe('95');
  expect(result.cash.amount).toBe('95');
  expect(result.holdings[0]?.remainingCost.value).toBeNull();
  const audit = readFileSync(new URL('../hosted/ledger-integrity.sql', import.meta.url), 'utf8');
  expect((await db.root.query(audit))[0]).toMatchObject({ failures: 0 });
});

it('posts a fully reinvested distribution as one reversible acquisition without broker cash', async () => {
  const a = await create(),
    i = await instrument();
  await post(a, 'open', {
    type: 'opening_position',
    instrument: i,
    date: '2021-01-01',
    quantity: '10',
    amount: '1000',
  });
  const distribution = {
    type: 'dividend',
    date: '2021-04-01',
    instrument: i,
    reference: 'REINVEST',
    amount: '120',
    withholding: '20',
    reinvestedUnits: '2',
  };
  await expect(post(a, 'invalid', { ...distribution, reinvestedUnits: '0' })).rejects.toThrow();
  const event = await post(a, 'income', distribution);
  await expect(post(a, 'duplicate', distribution)).rejects.toThrow();
  const entries = await ledger(a);
  expect(entries).toHaveLength(2);
  expect(replayInvestmentLedger('INR', entries)).toMatchObject({
    income: { amount: '100' },
    cash: { amount: '0' },
    holdings: [
      {
        quantity: '12',
        remainingCost: { value: { amount: '1100' } },
        lots: [
          { quantity: '10' },
          { quantity: '2', acquired: '2021-04-01', cost: { value: { amount: '100' } } },
        ],
      },
    ],
  });
  const audit = readFileSync(new URL('../hosted/ledger-integrity.sql', import.meta.url), 'utf8');
  expect((await db.root.query(audit))[0]).toMatchObject({ failures: 0 });
  await post(a, 'reverse', { type: 'reversal' }, event);
  expect(replayInvestmentLedger('INR', await ledger(a))).toMatchObject({
    income: { amount: '0' },
    cash: { amount: '0' },
    holdings: [{ quantity: '10' }],
  });
});

it('pages a single authorized revision across same-day ties and detects backfills', async () => {
  const id = await create();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await post(id, 'page-' + i, deposit));
  type Page = { events: InvestmentEvent[]; next: string | null; revision: string };
  const page = (
    after: string | null = null,
    revision: string | null = null,
    user = owner,
    limit = 2,
    aal: 'aal1' | 'aal2' = 'aal2',
  ) =>
    db.as(
      user,
      (s) =>
        s.rpcValue<Page>('investment_page', {
          p_account: id,
          p_after: after,
          p_revision: revision,
          p_limit: limit,
        }),
      { aal },
    );
  const snapshot = (user = owner) =>
    db.as(user, (s) =>
      s.rpcValue<{ ledger: Page | null }>('equity_snapshot', { p_family: family, p_account: id }),
    );
  expect((await snapshot(admin)).ledger).toBeNull();
  expect((await snapshot()).ledger?.events).toEqual(await ledger(id));
  const first = await page();
  const second = await page(first.next, first.revision);
  const last = await page(second.next, second.revision);
  expect(last.next).toBeNull();
  expect([...first.events, ...second.events, ...last.events].map((e) => e.id)).toEqual(ids);
  await expect(page(null, null, admin)).rejects.toThrow();
  await expect(page(null, null, owner, 2, 'aal1')).rejects.toThrow();
  await expect(page(null, null, owner, 251)).rejects.toThrow();
  await expect(page(crypto.randomUUID(), first.revision)).rejects.toThrow();
  await post(id, 'backdated', { ...deposit, date: '2020-02-01' });
  await expect(page(first.next, first.revision)).rejects.toThrow(/Ledger changed/);
  expect((await page()).events[0]?.date).toBe('2020-02-01');
});

// Larger runs are explicitly opt-in. Only the in-memory harness seeds these rows.
it('walks bounded real RPC pages without missing or duplicating an event', async () => {
  const id = await create();
  const scales = process.env.POKKISHAM_LEDGER_BENCH === '1' ? [1000, 10000, 50000] : [401];
  let previous = 0;
  for (const size of scales) {
    await db.root.query(
      `with inserted as (
 insert into public.investment_events(family_id,account_id,event_type,trade_date,currency,idempotency_key,request,created_by_user_id)
 select $1,$2,'deposit',date '2020-01-01'+(i/50),'INR','scale-'||i,'{}',$3 from generate_series($4::int,$5::int) i
 returning family_id,account_id,id)
 insert into public.investment_event_lines(family_id,account_id,event_id,line_no,line_kind,amount,currency)
 select family_id,account_id,id,1,'cash',1,'INR' from inserted`,
      [family, id, owner.id, previous + 1, size],
    );
    previous = size;
    const ids = new Set<string>(),
      times: number[] = [];
    let next: string | null = null,
      revision: string | null = null,
      maxBytes = 0;
    do {
      const start = performance.now();
      const page: { events: InvestmentEvent[]; next: string | null; revision: string } =
        await db.as(owner, (s) =>
          s.rpcValue('investment_page', { p_account: id, p_after: next, p_revision: revision }),
        );
      times.push(performance.now() - start);
      maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(page)));
      expect(page.events.length).toBeLessThanOrEqual(200);
      if (revision) expect(page.revision).toBe(revision);
      revision = page.revision;
      next = page.next;
      for (const e of page.events) ids.add(e.id);
      if (times.length > Math.ceil(size / 200)) throw Error('cursor failed to advance');
    } while (next);
    expect(ids.size).toBe(size);
    expect(times).toHaveLength(Math.ceil(size / 200));
    if (scales.length > 1)
      console.warn(
        'events, pages, median ms, max bytes',
        size,
        times.length,
        times.sort((a, b) => a - b)[Math.floor(times.length / 2)]?.toFixed(2),
        maxBytes,
      );
  }
}, 180000);
