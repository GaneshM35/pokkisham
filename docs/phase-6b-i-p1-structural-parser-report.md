# Phase 6B-I.P1 • Equity tradebook structural parser

**STRUCTURAL PARSER PASS** • 25 December 2026

The [source specification](phase-6b-i-report-specification-verification.md) remains **PARTIALLY VERIFIED — ADDITIONAL EVIDENCE REQUIRED** for financial interpretation. P1 covers one local, synthetic layout. It grants no authority to import or post.

## Contract and entry point

[Shared observation types](../packages/shared-types/src/broker-observations.ts) separate source metadata, raw fields, issues and typed execution observations. The [Zerodha reader](../packages/business-logic/src/broker/zerodha-equity-csv.ts) is an opt-in Node subpath. No app imports it. The accounting entry point remains broker-neutral.

```ts
import { zerodhaEquityCsv } from '@pokkisham/business-logic/zerodha-equity-csv';

const matches = zerodhaEquityCsv.identifies(fictionalBytes);
const result = zerodhaEquityCsv.parse([fictionalBytes]);
```

Identification checks the size and exact first line. Parsing independently validates every file. Version 1.0.0 identifies EQ-CSV-01, an internal layout label. Preserve LF including the final terminator and unquoted printable ASCII with this exact first line.

```csv
symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
```

- Reject the entire call on changed headers, BOM, CRLF, quotes, nonprintable or non-ASCII bytes, empty report, blank lines, wrong widths, missing final LF or resource overflow. No partial rows escape a structural failure. Rejection records a reason, zero-based input index and one-based physical line where applicable.
- Bound one call to 16 files, 10 MiB total, 50,000 data rows total, 8,192 bytes per data line and 4,096 per field. File count and line caps are conservative local implementation choices. Input bytes and observations reside in memory. The limits do not certify hostile-file isolation, memory or time budgets for deployment.
- Uncommitted results retain every field as text, input order, broker, format, report, parser and layout versions, exact-byte SHA-256, input index and source line. No random values or clock-derived metadata. Keep raw values private and untrusted. Never log, execute or interpolate them into a spreadsheet.
- Required blanks and invalid calendar, clock, ISIN shape or numeric values yield invalid rows without observations. A blank ISIN yields review with null ISIN. Other unverified fields yield review without a typed observation. Preserve even unsupported raw spellings. A structurally observed row is still uncommitted.
- Recognize only the observed buy and false tokens, EQ segment and NSE/EQ or BSE/A or BSE/B combinations. Preserve the timestamp without inventing an offset. Use shared calendar validation. Six-place quantity must be positive and whole with one or two integral digits. Positive six-place prices allow one to four integral digits. These widths and identifier patterns reflect the single template and may exclude legitimate unseen variants.
- Quantity and price retain their spelling. The shared 40-digit decimal contract multiplies at most 18 combined digits and emits exact gross without currency rounding. More than four fractional places prompts review. Currency, charges, settlement, auction meaning, product, timezone, scope, binding and instrument identity remain null. No catalogue lookup or write.
- Trade and order IDs remain exact strings including leading zeros. Multiple fills on one order survive. Exact repeats, different terms for the same exchange/segment/date/trade ID, reuse across scopes and conflicting symbol/ISIN evidence flag affected rows. These are provisional review hints within one call. Separate accounts could share apparent IDs. No row is merged, reserved, restored, reconciled or corrected.

## Evidence

Only the [four committed fictional fixtures](../fixtures/zerodha/equity-tradebook-csv/README.md) and synthetic test mutations were read as reports. No files from the ignored testfiles directory were opened. There was no independent sanitization confirmation for them.

| Fixture        | Checked result                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| first.csv      | Three observations, two distinct fills on the same order, exact products 200.5, 301.5 and 150.000012. Third flagged for gross scale. |
| overlap.csv    | Repeated evidence retained on both sides, distinct observation preserved.                                                            |
| disputed.csv   | Changed terms and matching evidence distinguished. Existing ledger state is unavailable by design.                                   |
| unresolved.csv | Blank ISIN, conflicting instrument evidence and cross-venue ID reuse flagged.                                                        |

[29 focused tests](../packages/business-logic/src/broker/zerodha-equity-csv.test.ts) passed, including deterministic repeated calls, leading zeros, 19-digit orders, malformed input, unverified tokens, exact 50,000-row acceptance and rejection of the next row. Negative mutations such as sell are fictional probes only. Local `npm run check` passed formatting, lint, type checking and 461 tests across 46 files. The initial type check required enabling the existing Node types in the business-logic workspace.

The parser accepts only byte arrays. Tests checked input immutability, no fetch calls and the emitted dependency graph through the shared date and decimal helpers. Only Node crypto and decimal.js remain as runtime dependencies outside those modules. No database connection, write RPC, holding, cash, claim registry or ledger mutation path exists. No hosted test, migration, storage change, persistence or deployment ran.

## Remaining review

Obtain independently sanitized examples and authoritative semantics for sale tokens, product and auction classification, identity scope and stability, timestamp timezone and ordering, account binding, fee scope and completeness, currency, reported gross and settlement rounding. Missing charges remain unknown. Supporting notes, ledger and custody evidence require independent verification. No upload, staging persistence, financial reconciliation, confirmation, restoration or 6C is approved. Preserve the two-copy recovery gate.

Implementation commit `36ffe48` and regression commit `3664604` follow accepted commits `23a6c52` and `a09f3e7`.
