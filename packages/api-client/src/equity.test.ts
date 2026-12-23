import { describe, it, expect, vi } from 'vitest';
import { availableOperations, equityFields, submitEquity, type EquityView } from './equity';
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
