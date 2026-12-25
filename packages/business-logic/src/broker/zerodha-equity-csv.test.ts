import { readFileSync } from 'node:fs';
import { it, expect, vi } from 'vitest';
import { zerodhaEquityCsv as parser, limits } from './zerodha-equity-csv';

const fixture = (name: string) =>
  readFileSync(
    new URL('../../../../fixtures/zerodha/equity-tradebook-csv/' + name + '.csv', import.meta.url),
  );
const first = fixture('first');
const [header = '', example = ''] = first.toString().split('\n');
const csv = (record: string) => Buffer.from(header + '\n' + record + '\n');
function rows(...files: Uint8Array[]) {
  const result = parser.parse(files);
  if (result.status !== 'uncommitted') throw Error(result.reason);
  return result.rows;
}
function edited(field: string, value: string) {
  const cells = example.split(',');
  const index = header.split(',').indexOf(field);
  expect(index).toBeGreaterThanOrEqual(0);
  cells[index] = value;
  return csv(cells.join(','));
}

it('identifies only the ordered header and preserves the complete raw record and source', () => {
  expect(parser.identifies(first)).toBe(true);
  const result = rows(first);
  expect(result).toHaveLength(3);
  expect(result[0]?.source).toEqual({
    broker: 'zerodha',
    report: 'equity-tradebook',
    layout: 'EQ-CSV-01',
    format: 'csv',
    parserVersion: '1.0.0',
    line: 2,
    inputIndex: 0,
    sha256: '4ba5200fe3f25c225e3f24d2aada5b927b86f6e9013217b769327b77347c5a64',
  });
  expect(result.map((r) => Object.values(r.raw).join(','))).toEqual(
    first.toString().trimEnd().split('\n').slice(1),
  );
  expect(result.map((r) => r.observation?.calculatedGross)).toEqual([
    '200.5',
    '301.5',
    '150.000012',
  ]);
  expect(result.map((r) => r.outcome)).toEqual(['observed', 'observed', 'review']);
  expect(result[2]?.issues).toEqual([{ code: 'gross-scale' }]);
  expect(result[2]?.observation).toMatchObject({
    orderId: '1900000000000000001',
    price: '150.000012',
    quantity: '1.000000',
    currency: null,
    charges: null,
    settlement: null,
    identityScope: null,
    accountBinding: null,
    timezone: null,
    product: null,
    instrumentId: null,
    auctionMeaning: null,
  });
});

it('retains separate fills at the same instant and never coerces leading zeros', () => {
  const [a, b] = rows(first);
  expect(a?.observation?.orderId).toBe(b?.observation?.orderId);
  expect(a?.observation?.tradeId).not.toBe(b?.observation?.tradeId);
  expect(rows(edited('trade_id', '000001'))[0]?.observation?.tradeId).toBe('000001');
  expect(rows(edited('order_id', '0000000000000001'))[0]?.observation?.orderId).toBe(
    '0000000000000001',
  );
  expect(
    rows(csv(example.replace('2.000000', '99.000000').replace('100.250000', '9999.999999')))[0]
      ?.observation?.calculatedGross,
  ).toBe('989999.999901');
});

it('marks both sides of overlaps and disagreements without collapsing, correcting or restoring', () => {
  const combined = rows(first, fixture('overlap'), fixture('disputed'));
  expect(combined).toHaveLength(7);
  for (const i of [1, 2, 3, 6])
    expect(combined[i]?.issues).toContainEqual({ code: 'repeated-candidate' });
  for (const i of [0, 5])
    expect(combined[i]?.issues).toContainEqual({ code: 'conflicting-candidate' });
  expect(combined[3]?.source).toMatchObject({ inputIndex: 1, line: 2 });
  expect(combined[4]?.issues).toEqual([]);
  expect(rows(first, first)).toHaveLength(6);
  expect(rows(first)[0]?.issues).toEqual([]);
});

it('leaves missing ISIN unresolved and flags multiple symbols and cross-venue reuse', () => {
  const [missing, ...collisions] = rows(fixture('unresolved'));
  expect(missing).toMatchObject({
    outcome: 'review',
    raw: { isin: '' },
    observation: { isin: null },
    issues: [{ code: 'missing-isin' }],
  });
  for (const row of collisions)
    expect(row.issues).toEqual([{ code: 'trade-id-reuse' }, { code: 'instrument-conflict' }]);
  const sameSymbol = rows(csv(example), edited('isin', 'INE991Z01012'));
  expect(sameSymbol.every((row) => row.issues.some((i) => i.code === 'instrument-conflict'))).toBe(
    true,
  );
});

it('requires all populated columns except the observed ISIN gap', () => {
  for (const field of header.split(',').filter((name) => name !== 'isin')) {
    const [row] = rows(edited(field, ''));
    expect(row).toMatchObject({ outcome: 'invalid', observation: null });
    expect(row?.issues).toContainEqual({ code: 'required', field });
  }
});

// Negative mutations are fictional and do not document additional broker formats.
it.each([
  ['trade_type', 'sell'],
  ['auction', 'true'],
  ['segment', 'FUT'],
  ['series', 'A'],
  ['exchange', 'OTHER'],
  ['quantity', '1.500000'],
  ['trade_id', '123.45'],
  ['order_id', '1e16'],
  ['symbol', '=SUM(A1)'],
  ['symbol', ' SYNALPHA'],
])('routes unverified %s representations to review', (field, value) => {
  const [row] = rows(edited(field, value));
  expect(row).toMatchObject({ outcome: 'review', observation: null });
  expect(row?.issues).toContainEqual({ code: 'unverified', field });
});

it.each([
  ['trade_date', '2031-02-29'],
  ['order_execution_time', '2031-02-04T10:11:12'],
  ['order_execution_time', '2031-02-03T24:00:00'],
  ['quantity', '0.000000'],
  ['quantity', '-1.000000'],
  ['price', '1e+6'],
  ['price', '0.000000'],
  ['price', '100.00'],
  ['isin', 'bogus'],
])('rejects invalid %s without inventing values', (field, value) => {
  expect(rows(edited(field, value))[0]).toMatchObject({ outcome: 'invalid', observation: null });
});

it('fails closed on drift, malformed input and unobserved dialects without partial output', () => {
  for (const h of [
    header.toUpperCase(),
    header.replace('isin,', ''),
    header + ',extra',
    header.replace('isin', 'symbol'),
    header.replace('symbol,isin', 'isin,symbol'),
    '\ufeff' + header,
    header + '\r',
  ]) {
    const input = Buffer.from(h + '\n' + example + '\n');
    expect(parser.identifies(input)).toBe(false);
    expect(parser.parse([input])).toMatchObject({
      status: 'rejected',
      reason: 'unsupported-header',
    });
  }
  for (const malformed of [
    csv(''),
    csv(example + ',more'),
    csv(example.slice(example.indexOf(',') + 1)),
    csv('"' + example),
    csv(example + '\0'),
    csv(example + 'é'),
    csv(example + '\r'),
    first.subarray(0, -1),
    Buffer.from(header + '\n'),
  ]) {
    const result = parser.parse([first, malformed]);
    expect(result).toMatchObject({ status: 'rejected', inputIndex: 1 });
    expect(result).not.toHaveProperty('rows');
  }
});

it('bounds aggregate input, field, record and row work', () => {
  expect(parser.parse([])).toMatchObject({ reason: 'file-count' });
  expect(parser.parse(Array(limits.files + 1).fill(first))).toMatchObject({ reason: 'file-count' });
  expect(parser.parse([first, Buffer.alloc(limits.bytes)])).toMatchObject({ reason: 'byte-limit' });
  expect(parser.parse([edited('symbol', 'A'.repeat(limits.fieldBytes + 1))])).toMatchObject({
    reason: 'field-limit',
  });
  expect(parser.parse([csv('A'.repeat(limits.lineBytes + 1))])).toMatchObject({
    reason: 'line-limit',
  });
  expect(parser.parse([csv((example + '\n').repeat(limits.rows) + example)])).toMatchObject({
    reason: 'row-limit',
    line: limits.rows + 2,
  });
});

it('is deterministic and isolated from persistence and application clients', () => {
  const bytes = Buffer.from(first);
  const files = [bytes, fixture('overlap'), fixture('unresolved'), fixture('disputed')];
  const network = vi.fn(() => {
    throw Error('unexpected network access');
  });
  vi.stubGlobal('fetch', network);
  try {
    const a = parser.parse(files);
    expect(a.status).toBe('uncommitted');
    expect(parser.parse(files)).toStrictEqual(a);
    expect(bytes).toEqual(first);
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps the runtime dependency graph free of storage, posting, RPC and catalogue clients', async () => {
  const ts = await import('typescript');
  // Check emitted imports so type-only shared contracts do not grant runtime capabilities.
  for (const [file, expected] of [
    ['./zerodha-equity-csv', ['node:crypto', '../dates', '../decimal']],
    ['../dates', []],
    ['../decimal', ['decimal.js']],
  ] as const) {
    const source = readFileSync(new URL(file + '.ts', import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    expect(
      ts
        .preProcessFile(outputText, true, true)
        .importedFiles.map((item) => item.fileName)
        .sort(),
    ).toEqual([...expected].sort());
  }
});

it('accepts the aggregate row boundary and retains each occurrence of a repeated execution', () => {
  const result = rows(Buffer.from(header + '\n' + (example + '\n').repeat(limits.rows)));
  expect(result).toHaveLength(limits.rows);
  expect(result.at(-1)?.source.line).toBe(limits.rows + 1);
  expect(result[0]?.issues).toContainEqual({ code: 'repeated-candidate' });
});
