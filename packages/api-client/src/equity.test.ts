import { describe, it, expect, vi } from 'vitest';
import {
  loadEquity,
  availableOperations,
  equityFields,
  submitEquity,
  type EquityView,
} from './equity';
import type { PokkishamClient } from './index';
const view: EquityView = {
  family: 'f',
  accounts: [],
  instruments: [{ id: 'stock', label: 'Synthetic ETF', kind: 'etf' }],
  members: [],
  history: [],
  detail: {
    account: {
      id: 'a',
      name: 'Demo',
      privacy: 'private',
      opened_on: '2020-01-01',
      managed_by_member_id: 'm',
    },
    holdings: [],
    owners: 'Member',
    manager: 'Member',
    grants: [],
    metrics: {
      Cash: '0',
      'Gross dividends': '0',
      Withheld: '0',
      Deductions: '0',
      'Net income': '0',
      'Trade charges': '0',
    },
    transactions: [
      {
        id: 'old',
        title: 'Reversed',
        description: 'Original',
        type: 'buy',
        active: false,
        reference: 'OLD',
      },
    ],
  },
};
describe('shared investment forms', () => {
  it('keeps disabled and stale records out of mutation choices', () => {
    expect(availableOperations({ ...view, detail: null })).not.toContain('buy');
    expect(equityFields(view, 'reversal')[0]?.options).toEqual([]);
  });
  it('posts canonical delivery strings without trusting supplied account or injected form fields', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const c = { rpc } as unknown as PokkishamClient;
    const buy = {
      instrument: 'stock',
      date: '2024-01-01',
      amount: '25.00',
      price: '12.5',
      quantity: '2',
      brokerage: '1',
      reference: 'B',
      p_account: 'outside',
      type: 'sell',
    };
    await submitEquity(c, view, 'buy', buy);
    expect(rpc).toHaveBeenCalledWith('post_investment_event', {
      p_account: 'a',
      p_key: 'entry-B',
      p_correct: undefined,
      p_event: {
        type: 'buy',
        delivery: true,
        instrument: 'stock',
        date: buy.date,
        amount: buy.amount,
        price: buy.price,
        quantity: '2',
        charges: { brokerage: '1' },
        reference: 'B',
      },
    });
    for (const change of Array.of<Record<string, string>>(
      { instrument: 'foreign' },
      { reference: 'OLD' },
      { correct: 'old' },
    ))
      await expect(submitEquity(c, view, 'buy', { ...buy, ...change })).rejects.toThrow();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

it('separates form, permission, session and unknown outcomes without resubmitting', async () => {
  const rpc = vi.fn();
  const client = { rpc } as unknown as PokkishamClient;
  const manage = () => submitEquity(client, view, 'manage', { name: 'Demo', privacy: 'shared' });
  await expect(submitEquity(client, view, 'manage', { name: 'Demo' })).rejects.toThrow('Privacy');
  expect(rpc).not.toHaveBeenCalled();
  for (const [status, code, message] of [
    [403, '42501', 'Access denied'],
    [401, 'PGRST301', 'Session'],
    [0, '', 'unknown'],
    [409, '23505', 'already exists'],
  ] as const) {
    rpc.mockResolvedValueOnce({ status, error: { code, message: 'sensitive' } });
    await expect(manage()).rejects.toThrow(message);
  }
  expect(rpc).toHaveBeenCalledTimes(4);
});

it('finishes every revision page before replay and discards partial or stale results', async () => {
  const event = (id: string) => ({
    id,
    type: 'deposit',
    date: '2020-01-01',
    currency: 'INR',
    reverses: null,
    replaces: null,
    charges: [],
    lines: [{ kind: 'cash', amount: '5' }],
  });
  const first = {
    accounts: [view.detail!.account],
    people: [],
    listings: [],
    names: [],
    positions: [],
    quotes: [],
    valuations: [],
    owners: [],
    benefits: [],
    grants: [],
    ledger: { revision: 'last', events: [event('first')], next: 'first' },
  };
  const run = (page: unknown) => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: first, error: null })
      .mockResolvedValueOnce(page);
    return loadEquity({ rpc } as unknown as PokkishamClient, 'f', 'a');
  };
  const second = { events: [event('last')], next: null, revision: 'last' };
  const result = await run({ data: second });
  expect(result.detail?.metrics.Cash).toContain('10');
  expect(result.detail?.transactions.map((t) => t.id)).toEqual(['last', 'first']);
  await expect(run({ error: { code: '42501' } })).rejects.toThrow();
  await expect(run({ data: { ...second, revision: 'changed' } })).rejects.toThrow();
  await expect(run({ data: { ...second, next: 'first' } })).rejects.toThrow();
});
