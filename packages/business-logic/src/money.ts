import type { CurrencyCode, FxRateTable, Money } from '@pokkisham/shared-types';
import { D, type Dec, dec, toDecimalString } from './decimal';

export class CurrencyMismatchError extends Error {
  constructor(expected: CurrencyCode, received: CurrencyCode) {
    super(`Currency mismatch: expected ${expected}, received ${received}`);
    this.name = 'CurrencyMismatchError';
  }
}

export class MissingFxRateError extends Error {
  constructor(currency: CurrencyCode, base: CurrencyCode) {
    super(`No exchange rate for ${currency} in a ${base}-based rate table`);
    this.name = 'MissingFxRateError';
  }
}

export function money(amount: Dec | string, currency: CurrencyCode): Money {
  const value = typeof amount === 'string' ? dec(amount) : amount;
  return { amount: toDecimalString(value), currency };
}

export function zeroMoney(currency: CurrencyCode): Money {
  return { amount: '0', currency };
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) throw new CurrencyMismatchError(a.currency, b.currency);
}

export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(dec(a.amount).plus(dec(b.amount)), a.currency);
}

export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(dec(a.amount).minus(dec(b.amount)), a.currency);
}

export function multiplyMoney(value: Money, factor: Dec): Money {
  return money(dec(value.amount).times(factor), value.currency);
}

/** Sums amounts that must all already be in `currency`. Never converts implicitly. */
export function sumMoney(items: readonly Money[], currency: CurrencyCode): Money {
  let total = new D(0);
  for (const item of items) {
    if (item.currency !== currency) throw new CurrencyMismatchError(currency, item.currency);
    total = total.plus(dec(item.amount));
  }
  return money(total, currency);
}

function rateFor(currency: CurrencyCode, fx: FxRateTable): Dec {
  if (currency === fx.base) return new D(1);
  const rate = fx.rates[currency];
  if (rate === undefined) throw new MissingFxRateError(currency, fx.base);
  return dec(rate);
}

/** Converts using an explicit rate table, crossing through its base currency if needed. */
export function convertMoney(value: Money, target: CurrencyCode, fx: FxRateTable): Money {
  if (value.currency === target) return value;
  const inBase = dec(value.amount).times(rateFor(value.currency, fx));
  return money(inBase.dividedBy(rateFor(target, fx)), target);
}

export function compareMoney(a: Money, b: Money): number {
  assertSameCurrency(a, b);
  return dec(a.amount).comparedTo(dec(b.amount));
}

export function isZeroMoney(value: Money): boolean {
  return dec(value.amount).isZero();
}
