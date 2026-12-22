import { dec } from '../../../packages/business-logic/src/decimal';
import { expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { replayInvestmentLedger } from '../../../packages/business-logic/src/investments';
import type { InvestmentEvent } from '../../../packages/shared-types/src/investments';
import { runRemoteSql } from './remote-sql';

/** Two independently dispatched HTTP requests use separate PostgREST transactions.
 * The winning caller is deliberately unspecified. Each race must have one loser.
 */
export async function checkInvestmentRaces(
  client: SupabaseClient,
  family: string,
  member: string,
  run: string,
) {
  if (!/^[a-f0-9]{8}$/.test(run)) throw new Error('Invalid synthetic run');
  const [instrument] = runRemoteSql<{ id: string }>(`select public.register_instrument(
   'Synthetic race ${run}','indian_equity','equity','INR','synthetic','${run}','2020-01-01') as id`);
  const { data: id, error } = await client.rpc('create_investment_account', {
    p_family_id: family,
    p_owner: member,
    p_name: 'Synthetic races ' + run,
    p_opened_on: '2020-01-01',
    p_kind: 'demat',
    p_currency: 'INR',
  });
  expect(error).toBeNull();
  const post = (key: string, reference: string, correct?: string) =>
    client.rpc('post_investment_event', {
      p_account: id,
      p_key: key,
      p_correct: correct ?? null,
      p_event: {
        type: 'buy',
        instrument: instrument!.id,
        quantity: '10',
        price: '100',
        amount: '1000',
        date: '2021-01-02',
        reference,
      },
    });
  const check = async (count: number) => {
    const response = await client.rpc('investment_ledger', { p_account: id });
    expect(response.error).toBeNull();
    const events = response.data as InvestmentEvent[];
    const active = events.filter(
      (e) => e.type === 'buy' && !events.some((r) => r.reverses === e.id),
    );
    expect(active).toHaveLength(count);
    const r = replayInvestmentLedger('INR', events);
    const units = dec('10').times(count);
    const invested = units.times('100');
    expect(r.cash.amount).toBe(dec('10000').minus(invested).toFixed());
    expect(r.holdings).toMatchObject([
      {
        quantity: units.toFixed(),
        remainingCost: { value: { amount: invested.toFixed() } },
        realized: { value: { amount: '0' } },
      },
    ]);
    expect(r.holdings[0]!.lots.map((l) => l.id)).toEqual(active.map((e) => e.lines[0]!.id));
    expect(
      r.holdings[0]!.lots.every((l) => l.quantity === '10' && l.cost.value?.amount === '1000'),
    ).toBe(true);
    const owners = await client
      .from('investment_holding_owners')
      .select('member_id,share_text')
      .eq('account_id', id);
    expect(owners.data).toEqual([{ member_id: member, share_text: '100.0000' }]);
  };
  const race = async (
    left: ReturnType<typeof post>,
    right: ReturnType<typeof post>,
    code: string,
  ) => {
    const pair = await Promise.all([left, right]);
    expect(pair.filter((r) => r.error === null)).toHaveLength(1);
    expect(pair.find((r) => r.error)?.error?.code).toBe(code);
    return pair.findIndex((r) => r.error === null);
  };
  const cash = await client.rpc('post_investment_event', {
    p_account: id,
    p_key: 'fund',
    p_event: { type: 'deposit', amount: '10000', date: '2021-01-01' },
  });
  expect(cash.error).toBeNull();
  const winner = await race(post('first', 'A'), post('overlap', 'A'), '23505');
  const first = await post(winner === 0 ? 'first' : 'overlap', 'A');
  expect(first.error).toBeNull();
  await check(1);
  await race(post('fix1', 'A', first.data), post('fix2', 'A', first.data), '42501');
  await check(1);
  const b = await post('second', 'B'),
    c = await post('third', 'C');
  expect([b.error, c.error]).toEqual([null, null]);
  await race(post('correctB', 'D', b.data), post('correctC', 'D', c.data), '23505');
  await check(3);
  const fourth = await post('fourth', 'F');
  expect(fourth.error).toBeNull();
  const match = await race(post('compete', 'E', fourth.data), post('new', 'E'), '23505');
  await check(match === 0 ? 4 : 5);
}
