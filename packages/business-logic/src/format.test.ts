import { describe, expect, it } from 'vitest';
import { formatMoney, formatPercent } from './format';
import { money } from './money';

describe('formatMoney', () => {
  it('uses Indian lakh/crore grouping for INR', () => {
    expect(formatMoney(money('123456789.5', 'INR'))).toBe('₹12,34,56,789.50');
    expect(formatMoney(money('100000', 'INR'))).toBe('₹1,00,000.00');
    expect(formatMoney(money('999', 'INR'))).toBe('₹999.00');
  });

  it('uses western grouping for USD', () => {
    expect(formatMoney(money('1234567.891', 'USD'))).toBe('$1,234,567.89');
  });

  it('rounds half up only at display time', () => {
    expect(formatMoney(money('0.005', 'INR'))).toBe('₹0.01');
    expect(formatMoney(money('2.675', 'INR'))).toBe('₹2.68');
  });

  it('formats negatives with a true minus sign and hides sign on zero', () => {
    expect(formatMoney(money('-1500', 'INR'))).toBe('−₹1,500.00');
    expect(formatMoney(money('-0.001', 'INR'))).toBe('₹0.00');
    expect(formatMoney(money('250', 'INR'), { signDisplay: 'always' })).toBe('+₹250.00');
  });

  it('compacts INR into lakh and crore', () => {
    expect(formatMoney(money('12500000', 'INR'), { compact: true })).toBe('₹1.25 Cr');
    expect(formatMoney(money('1250000', 'INR'), { compact: true })).toBe('₹12.50 L');
    expect(formatMoney(money('85400.75', 'INR'), { compact: true })).toBe('₹85,401');
    expect(formatMoney(money('-3500000', 'INR'), { compact: true })).toBe('−₹35.00 L');
    expect(formatMoney(money('1234500000000', 'INR'), { compact: true })).toBe('₹1,23,450.00 Cr');
  });

  it('compacts USD into K/M/B', () => {
    expect(formatMoney(money('1250000', 'USD'), { compact: true })).toBe('$1.25M');
    expect(formatMoney(money('48200', 'USD'), { compact: true })).toBe('$48.20K');
  });
});

describe('formatPercent', () => {
  it('formats with sign control', () => {
    expect(formatPercent('12.345')).toBe('12.35%');
    expect(formatPercent('12.345', { signDisplay: 'always' })).toBe('+12.35%');
    expect(formatPercent('-3.2', { decimals: 1 })).toBe('−3.2%');
  });
});
