import Decimal from 'decimal.js';
import type { DecimalString } from '@pokkisham/shared-types';

/**
 * Isolated Decimal constructor for all financial maths. 40 significant digits
 * is far beyond any realistic family balance; HALF_UP matches how Indian
 * banks and statements round paise.
 */
export const D = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -40,
  toExpPos: 40,
});

export type Dec = InstanceType<typeof D>;

const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;

export class InvalidDecimalError extends Error {
  constructor(value: unknown) {
    super(`Invalid decimal value: ${JSON.stringify(value)}`);
    this.name = 'InvalidDecimalError';
  }
}

export function isDecimalString(value: unknown): value is DecimalString {
  return typeof value === 'string' && DECIMAL_PATTERN.test(value);
}

/** Parses a decimal string. Numbers are rejected on purpose. */
export function dec(value: DecimalString): Dec {
  if (!isDecimalString(value)) throw new InvalidDecimalError(value);
  return new D(value);
}

/** Serialises without exponent notation. Pass `dp` to round to fixed places. */
export function toDecimalString(value: Dec, dp?: number): DecimalString {
  const text = dp === undefined ? value.toFixed() : value.toFixed(dp);
  return text === '-0' || /^-0\.0+$/.test(text) ? text.slice(1) : text;
}
