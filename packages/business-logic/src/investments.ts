import type { InvestmentEvent, InvestmentLine, CurrencyCode, Money } from '@pokkisham/shared-types';
import { D, dec, type Dec, toDecimalString } from './decimal';
import { money } from './money';

type Result =
  | { status: 'ok'; value: Money }
  | { status: 'incomplete_cost' | 'incomplete_price'; value: null; reason: string };
interface Lot {
  id: string;
  acquired: string | null;
  units: Dec;
  cost: Dec | null;
}
interface Position {
  quantity: Dec;
  cost: Dec | null;
  realized: Dec | null;
  lots: Lot[];
}

function invalid(): never {
  throw new Error('Invalid investment ledger');
}
function amount(line: InvestmentLine | undefined) {
  return dec(line?.amount ?? invalid());
}
function consume(lots: Lot[], quantity: Dec) {
  let remaining = quantity;
  while (remaining.gt(0)) {
    const lot = lots[0] ?? invalid();
    const used = D.min(remaining, lot.units);
    const left = lot.units.minus(used);
    if (left.isZero()) lots.shift();
    else {
      lot.cost = lot.cost?.times(left).div(lot.units) ?? null;
      lot.units = left;
    }
    remaining = remaining.minus(used);
  }
}

/** Consume a single account's ordered, complete investment_ledger response.
 * Same-day order comes from the database. Prices are already selected for
 * this currency and as-of date by the caller.
 */
export function replayInvestmentLedger(
  currency: CurrencyCode,
  events: readonly InvestmentEvent[],
  prices: ReadonlyMap<string, Money> = new Map(),
) {
  const byId = new Map(events.map((e) => [e.id, e]));
  if (byId.size !== events.length) invalid();
  const cancelled = new Set<string>();
  for (const e of events) {
    if (e.currency !== currency) invalid();
    if (e.type === 'reversal') {
      const id = e.reverses ?? invalid();
      if (!byId.has(id) || byId.get(id)?.type === 'reversal' || cancelled.has(id)) invalid();
      cancelled.add(id);
    }
  }
  let cash = new D(0);
  const positions = new Map<string, Position>();
  let date = '';
  for (const e of events) {
    if (date > e.date) invalid();
    date = e.date;
    if (cancelled.has(e.id) || e.type === 'reversal') continue;
    const movement = e.lines.find((l) => l.kind === 'cash');
    if (movement) cash = cash.plus(amount(movement));
    if (cash.lt(0)) invalid();
    if (e.type === 'deposit' || e.type === 'withdrawal') {
      if (!movement) invalid();
      continue;
    }
    const line = e.lines.find((l) => l.kind === 'security') ?? invalid();
    const id = line.holding ?? invalid();
    const p: Position = positions.get(id) ?? {
      quantity: new D(0),
      cost: new D(0),
      realized: new D(0),
      lots: [],
    };
    const delta = dec(line.quantity ?? invalid());
    const after = p.quantity.plus(delta);
    if (after.lt(0) || delta.isZero()) invalid();
    if (delta.gt(0)) {
      const basis =
        e.type === 'buy'
          ? amount(movement).negated()
          : line.amount === null || e.costStatus === 'partial'
            ? null
            : amount(line);
      p.cost = p.cost === null || basis === null ? null : p.cost.plus(basis);
      if (e.type === 'transfer_in') {
        let sum = new D(0);
        for (const fragment of e.lines.filter((l) => l.kind === 'transfer_lot')) {
          const units = dec(fragment.quantity ?? invalid());
          if (!units.gt(0)) invalid();
          sum = sum.plus(units);
          p.lots.push({
            id: fragment.id,
            acquired: fragment.acquired,
            units,
            cost: fragment.amount === null ? null : amount(fragment),
          });
        }
        if (!sum.eq(delta)) invalid();
      } else p.lots.push({ id: line.id, acquired: line.acquired, units: delta, cost: basis });
      p.lots.sort((a, b) => (a.acquired ?? '').localeCompare(b.acquired ?? ''));
    } else {
      const sold = delta.negated();
      const removed =
        e.type === 'transfer_out'
          ? line.amount === null
            ? null
            : amount(line)
          : (p.cost?.times(sold).div(p.quantity) ?? null);
      if (e.type === 'sell') {
        p.realized =
          p.realized === null || removed === null
            ? null
            : p.realized.plus(amount(movement)).minus(removed);
      }
      p.cost = after.isZero()
        ? new D(0)
        : p.cost === null || removed === null
          ? null
          : p.cost.minus(removed);
      consume(p.lots, sold);
    }
    p.quantity = after;
    positions.set(id, p);
  }
  const result = (v: Dec | null): Result =>
    v === null
      ? { status: 'incomplete_cost', value: null, reason: 'Missing acquisition cost' }
      : { status: 'ok', value: money(v, currency) };
  const missing: Result = { status: 'incomplete_price', value: null, reason: 'No usable price' };
  return {
    cash: money(cash, currency),
    holdings: Array.from(positions, ([holding, p]) => {
      const price = prices.get(holding);
      if (price && price.currency !== currency) invalid();
      const current = p.quantity.isZero()
        ? new D(0)
        : price
          ? p.quantity.times(dec(price.amount))
          : null;
      return {
        holding,
        quantity: toDecimalString(p.quantity),
        remainingCost: result(p.cost),
        realized: result(p.realized),
        currentValue: current === null ? missing : result(current),
        unrealized:
          current === null ? missing : result(p.cost === null ? null : current.minus(p.cost)),
        lots: p.lots.map((l) => ({
          id: l.id,
          acquired: l.acquired,
          quantity: toDecimalString(l.units),
          cost: result(l.cost),
        })),
      };
    }),
  };
}
