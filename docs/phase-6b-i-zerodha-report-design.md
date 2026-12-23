# Phase 6B-I — Zerodha Report Import and Reconciliation

Decision 21 is permanent. File-based ingestion is mandatory and must work without broker credentials, Kite or any broker API. Zerodha Console is the first adapter. The shared accounting engine stays broker-independent. Phase 6G adds adapters and broader investment imports.

**Review gate.** This is a design brief. Do not implement 6B-I until the product owner has reviewed and approved both scope and versioned parser contracts. Phase 6B implements manual equity accounting and screens only. No parser, ingestion endpoint, fixture schema or file support is approved here.

## Evidence required before a parser is approved

For each report, version and applicable CSV, XLSX, XLS or PDF combination, record authoritative structural evidence and its date, a synthetic reproduction, layout fingerprint, field mapping, locale, timezone, precision, signs, units, totals, required and optional sections, ambiguity rules and negative fixtures. No verified broker fixtures are present in the repository at this review. All combinations are unverified. Never infer a report schema from its filename, a generic example or this domain vocabulary. Fail closed on unknown versions or missing required columns. Use deterministic structured extraction. Quarantine unsupported PDF layouts.

| Zerodha report category      | Intended role when verified                                    |
| ---------------------------- | -------------------------------------------------------------- |
| Equity tradebook             | Individual execution candidates, including partial fills       |
| Dividend statements          | Gross, withholding, other deductions, net and payment evidence |
| Contract notes               | Execution corroboration and charges at their actual scope      |
| Funds statements and ledgers | Deposits, withdrawals and settlement reconciliation            |
| Tax P&L reports              | Independent tax comparison with method differences flagged     |
| Profit and loss reports      | Realized gain and cost comparison                              |
| Holdings statements          | Dated quantity and valuation checkpoints                       |
| Demat transaction statements | Securities movement and acquisition-history checks             |
| Corporate action records     | Entitlement, effective date, ratio and allotment evidence      |

## Adapter lifecycle and trust boundary

1. Require a current verified TOTP/AAL2 session and an authorized steward for a selected family and account before accepting bytes. Recheck permissions at each transition. Use composite family/account keys, RLS, SELECT-only clients, audited RPCs and private Storage with random server paths. Family Admin has no override. No direct bucket access.
2. Enforce byte limits while streaming. Check extension, actual container, signature, content, encoding and layout. Reject mismatches and ambiguous detection. Before enabling a format set bounded CPU, memory, nesting, entry count, expanded bytes, compression ratio, sheets, cells, rows, pages and text lengths. Reject traversal, links, encrypted or malformed content, embedded objects, macros, external relationships, formula cells and active PDF content. Parse in isolation with no network or code execution. Treat CSV as data, validate signed numeric fields strictly and neutralize formula injection on any spreadsheet export.
3. Select a deterministic adapter by broker, report category, format and evidenced layout version. Preserve version and file digest. Never send content to AI, OCR or external services without separate approval. No raw data, filenames, report identifiers, error snippets or amounts in logs.
4. Normalize to broker-neutral candidates with field-level provenance and explicit unknowns. Keep original references, report period, row/sheet/page locator, source digest, time and timezone when known, parser version and evidence links. Preserve conflicting observations separately.
5. Resolve instrument identity using verified ISIN and dated exchange/symbol listings. Never auto-match by company name alone. Flag ambiguous or unmatched securities.
6. Validate account mapping, dates, execution timestamps, trade/order identifiers, side, prices, quantities, currency, gross and net arithmetic, fees, income, transfers and corporate actions. Classify delivery, intraday, derivatives and unsupported or uncertain products separately. Only confirmed supported delivery activity may reach delivery holdings. Block missing history or inconsistent balances. Unknown cost stays null.
7. Use account-scoped file digests for exact retries and account-scoped economic identities for overlapping periods and cross-report matching. Prefer verified execution identities with their exchange, segment and date scope. An order may contain multiple fills. Weak or conflicting matches require review. Include manual and previously corrected history. Never silently merge identical-looking executions.
8. Link additional reports as evidence to the same event. Reconcile execution gross to settlement cash and charges, dividend income to receipts, transfers to demat movements, and quantities to dated holdings. Compare gains to broker P&L separately from tax P&L. Flag unexplained differences in quantity, cost, dates, missing purchases and corporate actions. A checkpoint or broker gain never creates a trade. Do not count a settlement as a second deposit.
9. Preview new, already recorded, conflicting, unsupported and unmatched rows with evidence, charge scope and expected account changes. No posting during preview.
10. Require explicit confirmation of a specific immutable preview revision. Invalidate it after changes to inputs, permissions, ledger or mappings. No default approval of allocation rules.
11. Serialize affected accounts in UUID order. In one database transaction recheck authorization, revision, identities and invariants, enforce unique keys, post approved events through the existing ledger, link evidence and record the result. Roll back the entire batch on failure. Concurrent retries return the existing result.
12. Keep account-private history and minimal audit actions with opaque IDs. Proposed retention for review is immediate access expiry on cancellation or rejection, 24 hours maximum for unconfirmed staging, and removal of original bytes and raw staging after confirmation. Purge via a monitored, retryable, separately approved cleanup process. Keep minimal immutable source references, digests, decisions and event links with the ledger. No deletion or backup changes are authorized by this proposal.
13. Correct via a new reviewed revision and linked reversal/replacement. Preserve evidence lineage, validate downstream lots and reverse paired transfers together. Never rewrite confirmed history.

## Reversal and restoration review requirement

Execution identities stay reserved after reversal. Imports must never automatically resurrect reversed transactions or overwrite approved corrections. Reconcile corrected broker reports against the entire existing correction chain. Restoration requires a separate explicit, authorized and audited decision preserving the execution identity and immutable history. Design and approve the mechanism during 6B-I. Do not weaken the registry.

## Phase 6B compatibility

Use account-scoped references, dated instrument identity, exact decimal strings, explicit delivery classification and stable event IDs. Keep quantities, execution prices, gross amounts, brokerage, STT, GST, stamp duty, exchange transaction charges, SEBI charges and other charges distinct. Carry actual trade-level charges once. Preserve contract, order, day or report-level amounts at source scope without prorating them. Require explicit approval of any proposed allocation methodology. Keep gross dividends, deductions, withholding and net receipts separate. Show provenance and incomplete results in both apps without exposing private counterparty records.

## Acceptance matrix for later review

Use only synthetic fixtures derived from verified formats. Test repeat files, overlaps, cross-report duplicates, multiple fills, different Zerodha accounts and family members, absent columns, schema drift, invalid quantities/prices, missing history, splits, bonuses, dividends, aggregate charges, blocked allocations, unsupported products, ambiguous identity, unauthorized reads and writes, revoked access, AAL1, concurrent confirmations, stale previews, rollback, corrections, retention expiry, malicious spreadsheets, archive bombs and malformed PDFs. No real family reports while the backup and recovery gate remains.
