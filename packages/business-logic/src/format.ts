import type { CurrencyCode, DecimalString, Money } from '@pokkisham/shared-types';
import { type Dec, dec } from './decimal';

const MINUS = '\u2212';

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  INR: '₹',
  USD: '$',
};

type Grouping = 'indian' | 'western';

const GROUPING: Record<CurrencyCode, Grouping> = {
  INR: 'indian',
  USD: 'western',
};

function groupInteger(digits: string, grouping: Grouping): string {
  if (grouping === 'western' || digits.length <= 3) {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${lastThree}`;
}

function formatAbsolute(value: Dec, decimals: number, grouping: Grouping): string {
  const [intPart = '0', fracPart] = value.abs().toFixed(decimals).split('.');
  const grouped = groupInteger(intPart, grouping);
  return fracPart ? `${grouped}.${fracPart}` : grouped;
}

type SignDisplay = 'auto' | 'always';

function signPrefix(value: Dec, decimals: number, signDisplay: SignDisplay): string {
  const rounded = value.toDecimalPlaces(decimals);
  if (rounded.isZero()) return '';
  if (rounded.isNegative()) return MINUS;
  return signDisplay === 'always' ? '+' : '';
}

const COMPACT_UNITS: Record<Grouping, ReadonlyArray<{ threshold: string; suffix: string }>> = {
  indian: [
    { threshold: '10000000', suffix: ' Cr' },
    { threshold: '100000', suffix: ' L' },
  ],
  western: [
    { threshold: '1000000000', suffix: 'B' },
    { threshold: '1000000', suffix: 'M' },
    { threshold: '1000', suffix: 'K' },
  ],
};

export interface FormatMoneyOptions {
  /** Fraction digits. Defaults to 2, or 0 for compact values below the first unit. */
  decimals?: number;
  /** INR: lakh/crore (₹1.25 Cr). USD: K/M/B ($1.25M). */
  compact?: boolean;
  signDisplay?: SignDisplay;
}

/**
 * Formats money for display. Rounding happens only here, at the presentation
 * edge; stored and computed values keep full precision.
 */
export function formatMoney(value: Money, options: FormatMoneyOptions = {}): string {
  const { compact = false, signDisplay = 'auto' } = options;
  const amount = dec(value.amount);
  const grouping = GROUPING[value.currency];
  const symbol = CURRENCY_SYMBOLS[value.currency];

  if (compact) {
    const unit = COMPACT_UNITS[grouping].find(({ threshold }) => amount.abs().gte(threshold));
    if (unit) {
      const decimals = options.decimals ?? 2;
      const scaled = amount.dividedBy(unit.threshold);
      return `${signPrefix(scaled, decimals, signDisplay)}${symbol}${formatAbsolute(scaled, decimals, grouping)}${unit.suffix}`;
    }
    const decimals = options.decimals ?? 0;
    return `${signPrefix(amount, decimals, signDisplay)}${symbol}${formatAbsolute(amount, decimals, grouping)}`;
  }

  const decimals = options.decimals ?? 2;
  return `${signPrefix(amount, decimals, signDisplay)}${symbol}${formatAbsolute(amount, decimals, grouping)}`;
}

export interface FormatPercentOptions {
  decimals?: number;
  signDisplay?: SignDisplay;
}

/** Formats a percentage value already expressed in percent units ("12.5" → "12.50%"). */
export function formatPercent(value: DecimalString, options: FormatPercentOptions = {}): string {
  const { decimals = 2, signDisplay = 'auto' } = options;
  const amount = dec(value);
  return `${signPrefix(amount, decimals, signDisplay)}${amount.abs().toFixed(decimals)}%`;
}
