# Phase 6B-I.S • Zerodha equity tradebook CSV

**PARTIALLY VERIFIED — ADDITIONAL EVIDENCE REQUIRED** • 24 December 2026

## Evidence boundary

EQ-CSV-01 is a local observation label, not a broker version. The owner supplied one independently sanitized, fictional template named `zerodha_equity_tradebook_synthetic.csv`. Read-only inspection covered every row. No copy of the input is committed. Its SHA-256 is `f8a7a5634f8f2c1ca25f98a21327674c1fb4cf5949e703f71d43e24cf93d19d0`. The [existing public register](phase-6b-i-report-format-register.md) establishes download availability. This sample establishes one layout. Neither establishes contractual field meanings or uniqueness across exports.

23,904 bytes, ASCII subset of UTF-8, no BOM, comma separators, LF including a final newline. No quotes, surrounding whitespace, preamble, blank records, trailer or totals observed. One header plus 201 distinct data records each have 13 fields. No proof of other encodings, quoting rules, permissible variations, export period completeness or report version.

```csv
symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
```

## Ordered field contract

CSV values are text. Types below describe proposed lossless handling. Require the complete exact header for this profile. Reject duplicate, missing, reordered or additional headers pending separate review. Require populated values for candidate evaluation except that an empty isin must survive staging as unresolved. This is an application safety rule. No broker-wide required or optional field declaration has been verified.

|   # | Exact field          | Observed representation                                                                                        | Interpretation and constraints                                                                                                 |
| --: | -------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
|   1 | symbol               | 39 strings, 3–10 characters, uppercase letters and ampersand                                                   | Preserve punctuation. Dated listing candidate only.                                                                            |
|   2 | isin                 | 200 populated, 38 distinct nonempty, 12 characters matching IN plus nine uppercase alphanumerics and one digit | One empty value on file line 19. Shape does not prove valid assignment. Resolve historically.                                  |
|   3 | trade_date           | 63 distinct valid YYYY-MM-DD dates                                                                             | Candidate economic date. No settlement or original acquisition date implied.                                                   |
|   4 | exchange             | NSE 175, BSE 26                                                                                                | Venue candidate. Preserve separate venue namespaces.                                                                           |
|   5 | segment              | EQ 201                                                                                                         | Observed segment code. Insufficient for delivery or instrument class.                                                          |
|   6 | series               | NSE EQ 175, BSE A 23, BSE B 3                                                                                  | Venue-specific evidence. No approved product inference.                                                                        |
|   7 | trade_type           | buy 201                                                                                                        | Candidate buy direction only. No sell token observed.                                                                          |
|   8 | auction              | false 201, lowercase                                                                                           | Preserve explicit text. No true, null or default semantics established.                                                        |
|   9 | quantity             | Positive decimal text, six fractional digits, all mathematically whole                                         | Candidate units. No fractional entitlement inference.                                                                          |
|  10 | price                | Positive decimal text, six fractional digits, 190 distinct values                                              | Candidate execution unit price. Currency, rounding, fee inclusion and precision semantics unverified.                          |
|  11 | trade_id             | 201 distinct digit strings, 6–9 digits                                                                         | Candidate fill reference. Preserve exact spelling and any leading zeros.                                                       |
|  12 | order_id             | 198 distinct digit strings, 16 digits for NSE and 19 for BSE                                                   | Grouping evidence. All 26 BSE values exceed the safe integer range in JavaScript. Never convert either identifier to a number. |
|  13 | order_execution_time | 198 distinct YYYY-MM-DDTHH:mm:ss strings                                                                       | No offset. All dates agree with trade_date and times are nondecreasing. Neither timezone nor tie-breaking sequence verified.   |

Three order IDs each occur twice at the same second with distinct trade IDs. The other 195 appear once. Preserve candidate fills separately. Neither order ID nor timestamp identifies a fill. One populated ISIN appears under two symbols. Check dated exchange listings before merging or splitting instruments.

## Accounting boundary

The file omits broker account identity, explicit delivery product, currency, settlement details, reported gross and net amounts, charge components, report controls, correction links and reversal state. Arithmetic products are derived checks only. For 76 rows the exact quantity times price requires more than four fractional places. The [existing posting function](../backend/supabase/migrations/20261225040000_reinvested_distributions.sql) reads amount and charge components at four decimals and quantity and price at eight. Preserve raw precision. Require an evidenced gross and rounding policy before confirmation. Do not round, truncate, infer currency or substitute zero charges.

See the [independent CSV contract](phase-6b-i-parser-contracts.md#eq-csv-01), [reconciliation decisions](phase-6b-i-reconciliation-specification.md#eq-csv-01) and [fictional fixtures with expected outcomes](../fixtures/zerodha/equity-tradebook-csv/README.md). Four new files contain ten invented rows. Offline checks compared all headers, widths, observed code combinations, decimal shapes, dates, identifier lengths, overlaps, conflicts, blank ISIN and example products. These are fixture checks only. No parser ran. All 201 source rows remain evidence only.

## Independent approval gates

| Report                                           | Verdict                                           | Next evidence                                                                                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Equity tradebook CSV                             | PARTIALLY VERIFIED — ADDITIONAL EVIDENCE REQUIRED | Confirm export version and variability, sell and other product examples, stable account binding, fill namespace, timestamp semantics, classification, currency, settlement and costs. |
| Equity tradebook XLSX                            | BLOCKED BY MISSING REPORT SPECIFICATIONS          | Independently sanitized workbook layout and cell types.                                                                                                                               |
| Holdings                                         | BLOCKED BY MISSING REPORT SPECIFICATIONS          | Dated balance layout and cutoff definitions.                                                                                                                                          |
| Dividend statement                               | BLOCKED BY MISSING REPORT SPECIFICATIONS          | Distribution identity, gross, deductions and bank receipt semantics.                                                                                                                  |
| XML contract notes                               | BLOCKED BY MISSING REPORT SPECIFICATIONS          | Reviewed hierarchy, namespaces, identifiers, fee scopes and totals.                                                                                                                   |
| PDF contract notes                               | BLOCKED BY MISSING REPORT SPECIFICATIONS          | Version-specific page structure, extraction evidence and security review.                                                                                                             |
| Funds, demat, P&L, Tax P&L and corporate actions | BLOCKED BY MISSING REPORT SPECIFICATIONS          | Each needs independent structure and semantic evidence for its role.                                                                                                                  |

No adapter is currently recommended for implementation. Evaluate each variant independently as evidence arrives. A comparison-only adapter may be reviewed separately from financial posting. Do not require unrelated report formats. Use the [offline guide](zerodha-report-download-and-sanitization-guide.md). Never supply original reports or credentials. No parser, upload, confirmation, retention infrastructure or Phase 6C approval.
