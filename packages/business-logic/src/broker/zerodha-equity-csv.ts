import { createHash } from 'node:crypto';
import type { ObservationRow, StructuralParser, StructuralResult } from '@pokkisham/shared-types';
import { isValidISODate } from '../dates';
import { dec, toDecimalString } from '../decimal';

const profile = {
  broker: 'zerodha',
  report: 'equity-tradebook',
  format: 'csv',
  layout: 'EQ-CSV-01',
  parserVersion: '1.0.0',
} as const;
const columns = [
  'symbol',
  'isin',
  'trade_date',
  'exchange',
  'segment',
  'series',
  'trade_type',
  'auction',
  'quantity',
  'price',
  'trade_id',
  'order_id',
  'order_execution_time',
] as const;
const header = Buffer.from(columns.join(',') + '\n', 'ascii');
type Field = (typeof columns)[number];
type Fields = Record<Field, string>;
export const limits = Object.freeze({
  files: 16,
  bytes: 10 * 1024 * 1024,
  rows: 50000,
  fieldBytes: 4096,
  lineBytes: 8192,
});

type Rejection =
  | 'file-count'
  | 'byte-limit'
  | 'row-limit'
  | 'field-limit'
  | 'line-limit'
  | 'unsupported-header'
  | 'unsupported-encoding-or-quoting'
  | 'empty-report'
  | 'column-count'
  | 'missing-final-lf';
type Issue =
  | { code: 'required' | 'invalid' | 'unverified'; field: Field }
  | {
      code:
        | 'missing-isin'
        | 'gross-scale'
        | 'repeated-candidate'
        | 'conflicting-candidate'
        | 'trade-id-reuse'
        | 'instrument-conflict';
    };
export type TradebookRow = ObservationRow<Fields, Issue>;
type Result = StructuralResult<TradebookRow, Rejection>;

function identifies(input: Uint8Array) {
  return input.byteLength <= limits.bytes && header.every((byte, i) => input[i] === byte);
}

function validate(raw: Fields, source: TradebookRow['source']): TradebookRow {
  const issues: Issue[] = [];
  const check = (field: Field, valid: boolean, code: 'invalid' | 'unverified' = 'unverified') => {
    if (!raw[field]) issues.push({ code: 'required', field });
    else if (!valid) issues.push({ code, field });
  };
  check('symbol', /^[A-Z&]{3,10}$/.test(raw.symbol));
  if (!raw.isin) issues.push({ code: 'missing-isin' });
  else check('isin', /^IN[A-Z0-9]{9}[0-9]$/.test(raw.isin), 'invalid');
  check('trade_date', isValidISODate(raw.trade_date), 'invalid');
  check('exchange', raw.exchange === 'NSE' || raw.exchange === 'BSE');
  check('segment', raw.segment === 'EQ');
  check(
    'series',
    raw.exchange === 'NSE'
      ? raw.series === 'EQ'
      : raw.exchange === 'BSE' && ['A', 'B'].includes(raw.series),
  );
  check('trade_type', raw.trade_type === 'buy');
  check('auction', raw.auction === 'false');
  check('trade_id', /^\d{6,9}$/.test(raw.trade_id));
  check(
    'order_id',
    raw.exchange === 'NSE'
      ? /^\d{16}$/.test(raw.order_id)
      : raw.exchange === 'BSE' && /^\d{19}$/.test(raw.order_id),
  );
  check(
    'order_execution_time',
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(raw.order_execution_time) &&
      raw.order_execution_time.slice(0, 10) === raw.trade_date,
    'invalid',
  );

  // Bound operand widths before decimal construction. At most 18 digits combined.
  for (const field of ['quantity', 'price'] as const) {
    const value = raw[field];
    if (!/^\d+\.\d{6}$/.test(value) || /^0+\.000000$/.test(value)) check(field, false, 'invalid');
    else
      check(
        field,
        field === 'quantity' ? /^\d{1,2}\.000000$/.test(value) : /^\d{1,4}\.\d{6}$/.test(value),
      );
  }
  if (issues.some((i) => 'field' in i)) {
    const invalid = issues.some((i) => i.code === 'invalid' || i.code === 'required');
    return { source, raw, outcome: invalid ? 'invalid' : 'review', issues, observation: null };
  }
  const gross = dec(raw.quantity).times(dec(raw.price));
  if (gross.decimalPlaces() > 4) issues.push({ code: 'gross-scale' });
  return {
    source,
    raw,
    outcome: issues.length ? 'review' : 'observed',
    issues,
    observation: {
      symbol: raw.symbol,
      isin: raw.isin || null,
      exchange: raw.exchange,
      segment: raw.segment,
      series: raw.series,
      tradeDate: raw.trade_date,
      executionTime: raw.order_execution_time,
      tradeId: raw.trade_id,
      orderId: raw.order_id,
      direction: 'buy',
      quantity: raw.quantity,
      price: raw.price,
      calculatedGross: toDecimalString(gross),
      timezone: null,
      product: null,
      auctionMeaning: null,
      currency: null,
      charges: null,
      settlement: null,
      accountBinding: null,
      instrumentId: null,
      identityScope: null,
    },
  };
}

// Review hints across the supplied inputs only. Never collapse rows or assert identity.
function annotate(rows: TradebookRow[]) {
  const byTrade = new Map<string, string>();
  const byCandidate = new Map<string, string>();
  const bySecurity = new Map<string, string>();
  const byListing = new Map<string, string>();
  const conflicts = new Set<string>();
  const occurrences = new Map<string, number>();
  const compare = (map: Map<string, string>, key: string, value: string) => {
    const previous = map.get(key);
    if (previous === undefined) map.set(key, value);
    else if (previous !== value) conflicts.add(key);
  };
  const keys = (r: Fields) => ({
    trade: 'trade:' + r.trade_id,
    candidate: JSON.stringify([r.exchange, r.segment, r.trade_date, r.trade_id]),
    security: 'isin:' + r.isin,
    listing: JSON.stringify([r.exchange, r.symbol]),
  });
  for (const { raw: r } of rows) {
    const k = keys(r);
    if (r.trade_id) {
      compare(byTrade, k.trade, k.candidate);
      const exact = JSON.stringify(r);
      compare(byCandidate, k.candidate, exact);
      occurrences.set(exact, (occurrences.get(exact) ?? 0) + 1);
    }
    if (r.isin && r.symbol) {
      compare(bySecurity, k.security, r.symbol);
      compare(byListing, k.listing, r.isin);
    }
  }
  return rows.map((row) => {
    const k = keys(row.raw);
    const issues = [...row.issues];
    if ((occurrences.get(JSON.stringify(row.raw)) ?? 0) > 1)
      issues.push({ code: 'repeated-candidate' });
    if (conflicts.has(k.candidate)) issues.push({ code: 'conflicting-candidate' });
    if (conflicts.has(k.trade)) issues.push({ code: 'trade-id-reuse' });
    if (conflicts.has(k.security) || conflicts.has(k.listing))
      issues.push({ code: 'instrument-conflict' });
    return issues.length && row.outcome !== 'invalid'
      ? { ...row, outcome: 'review' as const, issues }
      : { ...row, issues };
  });
}

function parse(inputs: readonly Uint8Array[]): Result {
  const rows: TradebookRow[] = [];
  if (!inputs.length || inputs.length > limits.files)
    return { status: 'rejected', reason: 'file-count', inputIndex: 0, line: null };
  let bytes = 0;
  for (const [inputIndex, input] of inputs.entries()) {
    const reject = (reason: Rejection, line: number | null = null): Result => ({
      status: 'rejected',
      reason,
      inputIndex,
      line,
    });
    bytes += input.byteLength;
    if (bytes > limits.bytes) return reject('byte-limit');
    // Snapshot once so digest and raw fields describe the same bytes.
    const file = Buffer.from(input);
    if (!identifies(file)) return reject('unsupported-header', 1);
    if (file.length === header.length) return reject('empty-report');
    const sha256 = createHash('sha256').update(file).digest('hex');
    let start = header.length,
      line = 2;
    while (start < file.length) {
      if (rows.length >= limits.rows) return reject('row-limit', line);
      const end = file.indexOf(10, start);
      if (end < 0) return reject('missing-final-lf', line);
      if (end - start > limits.lineBytes) return reject('line-limit', line);
      const record = file.toString('latin1', start, end);
      // The observed profile is strictly unquoted printable ASCII with LF records.
      if (/[^ -~]|"/.test(record)) return reject('unsupported-encoding-or-quoting', line);
      const cells = record.split(',', columns.length + 1);
      if (cells.length !== columns.length) return reject('column-count', line);
      if (cells.some((cell) => cell.length > limits.fieldBytes)) return reject('field-limit', line);
      const raw = Object.fromEntries(columns.map((key, i) => [key, cells[i]!])) as Fields;
      rows.push(validate(raw, { ...profile, inputIndex, line, sha256 }));
      start = end + 1;
      line++;
    }
  }
  return { status: 'uncommitted', rows: annotate(rows) };
}

export const zerodhaEquityCsv: StructuralParser<TradebookRow, Rejection> = Object.freeze({
  ...profile,
  identifies,
  parse,
});
