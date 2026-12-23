import { it, expect } from 'vitest';
import type { InvestmentEvent, InvestmentLine } from '@pokkisham/shared-types';
import { replayInvestmentLedger } from './investments';
function event(
  id: string,
  type: InvestmentEvent['type'],
  cash: string | null,
  quantity?: string,
): InvestmentEvent {
  const line: InvestmentLine = {
    id,
    holding: null,
    quantity: null,
    amount: cash,
    acquired: null,
    price: null,
    kind: 'cash',
  };
  const lines = cash ? [line] : [];
  if (quantity) lines.push({ ...line, holding: 'stock', quantity, kind: 'security' });
  return {
    id,
    type,
    currency: 'INR',
    date: '2024-01-01',
    lines,
    charges: [],
    costStatus: null,
    reverses: null,
    replaces: null,
  };
}
const deposit = event('d', 'deposit', '5000'),
  first = event('a', 'buy', '-1020', '10'),
  second = event('b', 'buy', '-1220', '10'),
  sale = event('s', 'sell', '1790', '-12');
it('keeps WAC performance independent from remaining FIFO basis and broker cash', () => {
  const r = replayInvestmentLedger(
    'INR',
    [deposit, first, second, sale],
    new Map([['stock', { amount: '140', currency: 'INR' }]]),
  );
  expect(r.cash.amount).toBe('4550');
  expect(r.holdings).toMatchObject([
    {
      quantity: '8',
      remainingCost: { value: { amount: '896' } },
      realized: { value: { amount: '446' } },
      unrealized: { value: { amount: '224' } },
      lots: [{ id: 'b', quantity: '8', cost: { value: { amount: '976' } } }],
    },
  ]);
});
it('rebuilds after a reversal and rejects overdrawn history', () => {
  const reverse = { ...event('r', 'reversal', null), reverses: 's' };
  expect(
    replayInvestmentLedger('INR', [deposit, first, second, sale, reverse]).holdings[0]?.quantity,
  ).toBe('20');
  expect(() => replayInvestmentLedger('INR', [deposit, first, sale])).toThrow();
  expect(() => replayInvestmentLedger('USD', [deposit])).toThrow();
  expect(() => replayInvestmentLedger('INR', [first])).toThrow();
});
it('distinguishes unknown cost and missing price from zero', () => {
  const r = replayInvestmentLedger('INR', [event('o', 'opening_position', null, '10')]);
  expect(r.holdings[0]).toMatchObject({
    remainingCost: { value: null, status: 'incomplete_cost' },
    currentValue: { value: null, status: 'incomplete_price' },
  });
});
it('rejects malformed legs instead of silently replaying a partial event', () => {
  for (const bad of [
    event('bad', 'deposit', '-1'),
    event('bad', 'sell', '100', '1'),
    event('bad', 'transfer_out', null, '-1'),
    { ...first, lines: [...first.lines, ...first.lines] },
  ]) {
    expect(() => replayInvestmentLedger('INR', [deposit, bad])).toThrow();
  }
});
it('clears unknown remaining basis after full disposal but preserves unknown realized results', () => {
  const r = replayInvestmentLedger('INR', [
    event('open', 'opening_position', null, '10'),
    event('sell', 'sell', '2000', '-10'),
    first,
  ]);
  expect(r.holdings[0]).toMatchObject({
    quantity: '10',
    remainingCost: { value: { amount: '1020' } },
    realized: { status: 'incomplete_cost', value: null },
  });
});

import { selectEquityQuote } from './investments';
it('prioritizes authorized dated prices, separates missing, stale and zero after splits', () => {
  const rows = [
    { date: '2023-01-01', price: '12', source: 'manual_override' },
    { date: '2023-01-01', price: '15', source: 'statement' },
    { date: '2023-01-02', price: '0', source: 'manual' },
  ] as const;
  expect(selectEquityQuote(rows, '2022-12-31')).toBeNull();
  expect(selectEquityQuote(rows, '2023-01-01')).toMatchObject({ price: '12', stale: false });
  expect(selectEquityQuote(rows, '2023-01-04')).toMatchObject({ price: '0', stale: true });
  expect(selectEquityQuote(rows, '2023-01-04', '2023-01-03')).toBeNull();
});
