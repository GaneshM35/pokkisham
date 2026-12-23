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
  let consumed = 0;
  let remaining = quantity;
  while (remaining.gt(0)) {
    const lot = lots[consumed] ?? invalid();
    const used = D.min(remaining, lot.units);
    const left = lot.units.minus(used);
    if (left.isZero()) consumed++;
    else {
      lot.cost = lot.cost?.times(left).div(lot.units) ?? null;
      lot.units = left;
    }
    remaining = remaining.minus(used);
  }
  if (consumed) lots.splice(0, consumed);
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
    if (e.type !== 'reversal' && e.reverses !== null) invalid();
    if (e.type === 'reversal') {
      const id = e.reverses ?? invalid();
      if (!byId.has(id) || byId.get(id)?.type === 'reversal' || cancelled.has(id)) invalid();
      cancelled.add(id);
    }
  }
  let cash = new D(0);
  const positions = new Map<string, Position>();
  let income = new D(0),
    grossIncome = new D(0),
    charges = new D(0),
    withheld = new D(0),
    deductions = new D(0);
  let date = '';
  for (const e of events) {
    if (date > e.date) invalid();
    date = e.date;
    if (cancelled.has(e.id) || e.type === 'reversal') continue;
    const movement = e.lines.find((l) => l.kind === 'cash');
    if (e.type === 'dividend') {
      const gross = amount(e.lines.find((l) => l.kind === 'income'));
      const tax = amount(e.lines.find((l) => l.kind === 'withholding'));
      const other = amount(e.lines.find((l) => l.kind === 'cost_adjust'));
      const reinvested = e.lines.find((l) => l.kind === 'security');
      const net = amount(reinvested ?? movement);
      if (
        reinvested &&
        (movement ||
          net.isZero() ||
          reinvested.holding !== e.lines.find((l) => l.kind === 'income')?.holding)
      )
        invalid();
      if (
        e.lines.length !== 4 ||
        gross.lte(0) ||
        tax.lt(0) ||
        other.lt(0) ||
        net.lt(0) ||
        !gross.minus(tax).minus(other).eq(net)
      )
        invalid();
      if (!reinvested) cash = cash.plus(net);
      income = income.plus(net);
      grossIncome = grossIncome.plus(gross);
      withheld = withheld.plus(tax);
      deductions = deductions.plus(other);
      if (!reinvested) continue;
    }
    for (const charge of e.charges) charges = charges.plus(dec(charge.amount));
    const cashOnly = e.type === 'deposit' || e.type === 'withdrawal';
    const trade = e.type === 'rights' || e.type === 'buy' || e.type === 'sell';
    const transfer = e.type === 'bonus' || e.type === 'transfer_in' || e.type === 'transfer_out';
    if (
      !cashOnly &&
      !trade &&
      !transfer &&
      e.type !== 'dividend' &&
      e.type !== 'split' &&
      e.type !== 'opening_position'
    )
      invalid();
    if (
      e.lines.filter((l) => l.kind === 'cash').length !== (cashOnly || trade ? 1 : 0) ||
      e.lines.filter((l) => l.kind === 'security').length !== (cashOnly ? 0 : 1) ||
      (!transfer && e.lines.some((l) => l.kind === 'transfer_lot'))
    )
      invalid();
    if (movement) {
      const flow = amount(movement);
      if (e.type === 'deposit' ? flow.lte(0) : e.type === 'sell' ? flow.lt(0) : flow.gte(0))
        invalid();
    }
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
    if (e.type === 'split') {
      if (after.lte(0) || p.quantity.lte(0) || delta.isZero()) invalid();
      for (const lot of p.lots) {
        lot.units = lot.units.times(after).div(p.quantity);
        if (!lot.units.isInteger()) invalid();
      }
      p.quantity = after;
      continue;
    }
    if (
      after.lt(0) ||
      delta.isZero() ||
      delta.lt(0) !== (e.type === 'sell' || e.type === 'transfer_out')
    )
      invalid();
    if (transfer) {
      const fragments = e.lines.filter((l) => l.kind === 'transfer_lot');
      let total = new D(0);
      for (const fragment of fragments) {
        const units = dec(fragment.quantity ?? invalid());
        if (fragment.holding !== id || units.isZero() || units.lt(0) !== delta.lt(0)) invalid();
        total = total.plus(units);
      }
      if (!total.eq(delta)) invalid();
    }
    if (delta.gt(0)) {
      const basis =
        e.type === 'buy' || e.type === 'rights'
          ? amount(movement).negated()
          : line.amount === null || e.costStatus === 'partial'
            ? null
            : amount(line);
      if (basis?.lt(0)) invalid();
      p.cost = p.cost === null || basis === null ? null : p.cost.plus(basis);
      const start = p.lots.length;
      if (e.type === 'transfer_in' || e.type === 'bonus') {
        for (const fragment of e.lines.filter((l) => l.kind === 'transfer_lot')) {
          const units = dec(fragment.quantity ?? invalid());
          p.lots.push({
            id: fragment.id,
            acquired: fragment.acquired,
            units,
            cost: fragment.amount === null ? null : amount(fragment),
          });
        }
      } else p.lots.push({ id: line.id, acquired: line.acquired, units: delta, cost: basis });
      // Most acquisitions arrive in FIFO order. Preserve insertion order on ties.
      for (let i = Math.max(start, 1); i < p.lots.length; i++) {
        if ((p.lots[i - 1]?.acquired ?? '').localeCompare(p.lots[i]?.acquired ?? '') > 0) {
          p.lots.sort((a, b) => (a.acquired ?? '').localeCompare(b.acquired ?? ''));
          break;
        }
      }
    } else {
      const sold = delta.negated();
      const removed = after.isZero()
        ? p.cost
        : e.type === 'transfer_out'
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
    income: money(income, currency),
    grossIncome: money(grossIncome, currency),
    withheld: money(withheld, currency),
    deductions: money(deductions, currency),
    charges: money(charges, currency),
    holdings: Array.from(positions, ([holding, p]) => {
      const price = prices.get(holding);
      if (price && (price.currency !== currency || dec(price.amount).lt(0))) invalid();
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

export interface EquityQuote {
  date: string;
  source: 'manual_override' | 'statement' | 'manual';
  price: string;
  recorded?: string;
}
/** Call with a single holding's authorized INR observations. Never use a
 * pre-action price for a post-action quantity or project a future price back. */
export function selectEquityQuote(quotes: readonly EquityQuote[], asOf: string, lastAction = '') {
  const rank = { manual_override: 0, statement: 1, manual: 2 };
  const selected = quotes
    .filter((q) => q.date <= asOf && q.date >= lastAction && !dec(q.price).isNegative())
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        rank[a.source] - rank[b.source] ||
        (b.recorded ?? '').localeCompare(a.recorded ?? ''),
    )[0];
  if (!selected) return null;
  return { ...selected, stale: selected.date < asOf, value: money(selected.price, 'INR') };
}
