import { describe, expect, it } from 'vitest';
import type { FxRateTable } from '@pokkisham/shared-types';
import { InvalidDecimalError, dec, toDecimalString } from './decimal';
import {
  CurrencyMismatchError,
  MissingFxRateError,
  addMoney,
  convertMoney,
  money,
  subtractMoney,
  sumMoney,
} from './money';

const fx: FxRateTable = { base: 'INR', asOf: '2026-12-01', rates: { USD: '84.50' } };

describe('decimal parsing', () => {
  it('rejects non-decimal input, including exponent and empty strings', () => {
    for (const bad of ['', '1e5', 'NaN', '1,000', ' 1', '.5', '1.']) {
      expect(() => dec(bad)).toThrow(InvalidDecimalError);
    }
  });

  it('serialises without exponent notation and normalises negative zero', () => {
    expect(toDecimalString(dec('0.0000001'))).toBe('0.0000001');
    expect(toDecimalString(dec('-0.001'), 2)).toBe('0.00');
  });
});

describe('money arithmetic', () => {
  it('avoids floating-point drift', () => {
    expect(addMoney(money('0.1', 'INR'), money('0.2', 'INR')).amount).toBe('0.3');
  });

  it('keeps full precision on large values', () => {
    const total = sumMoney([money('9999999999999.99', 'INR'), money('0.01', 'INR')], 'INR');
    expect(total.amount).toBe('10000000000000');
  });

  it('refuses to mix currencies', () => {
    expect(() => addMoney(money('1', 'INR'), money('1', 'USD'))).toThrow(CurrencyMismatchError);
    expect(() => sumMoney([money('1', 'USD')], 'INR')).toThrow(CurrencyMismatchError);
  });

  it('subtracts into negative values', () => {
    expect(subtractMoney(money('100', 'INR'), money('250.5', 'INR')).amount).toBe('-150.5');
  });
});

describe('currency conversion', () => {
  it('converts into the base currency with an explicit rate', () => {
    expect(convertMoney(money('100', 'USD'), 'INR', fx)).toEqual({
      amount: '8450',
      currency: 'INR',
    });
  });

  it('converts out of the base currency', () => {
    expect(convertMoney(money('8450', 'INR'), 'USD', fx).amount).toBe('100');
  });

  it('returns the same value when no conversion is needed', () => {
    const value = money('42', 'INR');
    expect(convertMoney(value, 'INR', fx)).toBe(value);
  });

  it('fails loudly when a rate is missing', () => {
    const empty: FxRateTable = { base: 'INR', asOf: '2026-12-01', rates: {} };
    expect(() => convertMoney(money('1', 'USD'), 'INR', empty)).toThrow(MissingFxRateError);
  });
});
