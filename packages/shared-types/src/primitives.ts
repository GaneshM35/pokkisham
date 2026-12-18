/**
 * Base value types shared by every Pokkisham domain.
 *
 * Monetary amounts are carried as decimal strings (e.g. "1250000.50") and are
 * never represented as JavaScript numbers. All arithmetic goes through
 * `@pokkisham/business-logic`, which uses arbitrary-precision decimals.
 */

/** A base-10 decimal encoded as a string, e.g. "1234.5678" or "-12.50". */
export type DecimalString = string;

/** Calendar date without time or timezone, formatted YYYY-MM-DD. */
export type ISODate = string;

/** Instant in time, ISO 8601 with offset, e.g. "2026-12-18T10:15:00+05:30". */
export type ISODateTime = string;

/** UUID primary keys, matching PostgreSQL `uuid` columns. */
export type UUID = string;

export const SUPPORTED_CURRENCIES = ['INR', 'USD'] as const;

/** ISO 4217 code. Extend `SUPPORTED_CURRENCIES` to add more. */
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export interface Money {
  amount: DecimalString;
  currency: CurrencyCode;
}

/**
 * Explicit exchange rates used to bring foreign-currency values into a base
 * currency. `rates[X]` is the number of base units per one unit of X.
 * Conversions never happen implicitly — callers must supply this table.
 */
export interface FxRateTable {
  base: CurrencyCode;
  asOf: ISODate;
  rates: Partial<Record<CurrencyCode, DecimalString>>;
}
