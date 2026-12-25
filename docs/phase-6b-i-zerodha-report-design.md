# Phase 6B-I — Zerodha Report Import and Reconciliation

Decision 21 is permanent. File-based ingestion is mandatory and must work without broker credentials, Kite or any broker API. Zerodha Console is the first adapter. The shared accounting engine stays broker-independent. Phase 6G adds adapters and broader investment imports.

**Review gate.** Readiness, research and design through .2 are accepted in principle. [Decision 24](phase-6-investment-architecture-assessment.md) and [6B-I.R](phase-6b-i-readiness-remediation.md) preserve separate approval for original retention and aggregate charge allocation. File limits and staging lifetime remain provisional. Do not implement parsers or ingestion until the product owner has reviewed and approved both scope and versioned parser contracts. Phase 6B implements manual equity accounting and screens only. The subsequent [P1 approval](phase-6b-i-p1-structural-parser-report.md) covers only local structural observations for EQ-CSV-01.

## Evidence required before a parser is approved

For each report, version and applicable CSV, XLSX, XLS or PDF combination, record authoritative structural evidence and its date, a synthetic reproduction, layout fingerprint, field mapping, locale, timezone, precision, signs, units, totals, required and optional sections, ambiguity rules and negative fixtures. The [CSV review](phase-6b-i-report-specification-verification.md) includes fictional fixtures for one observed layout. All combinations lack a complete verified schema. Never infer a report schema from its filename, a generic example or this domain vocabulary. Fail closed on unknown versions or missing required columns. Use deterministic structured extraction. Quarantine unsupported PDF layouts.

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
3. Select a deterministic adapter by broker, report category, format and evidenced layout version. Preserve version and file digest. Never send content to AI, OCR or external services. No raw data, filenames, report identifiers, error snippets or amounts in logs.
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

## 6B-I.2 • Transaction and recovery proposal

Read the [evidence register](phase-6b-i-report-format-register.md), [internal parser contracts](phase-6b-i-parser-contracts.md), [reconciliation and restoration specification](phase-6b-i-reconciliation-specification.md), [privacy limits](phase-6b-i-import-security-and-retention.md), [measurements](phase-6b-i-scalability-assessment.md) and [approval roadmap](phase-6b-i-implementation-roadmap.md) together. These are proposed interfaces. No database objects or broker readers have been enabled.

### State and progress

One initiating steward, family, account and immutable input generation per batch. Related batches may supply evidence through versioned links within that account. Bind all dependencies to the preview and revalidate them together. A transfer needs both accounts and separate paired approval. Exclude it from initial single-account confirmation.

- Receiving → quarantined → identified → parsing → validating → review → confirmed. Report bytes received, verified chunks, rows classified, unresolved counts and last safe checkpoint. Show confirmation pending until a durable receipt exists. No portfolio data is published during staging.
- Allow only sequential verified upload offsets with generation and digest checks. Resume the same unexpired session after reauthorization or restart with a new generation. Incomplete files cannot enter detection.
- Use expiring worker leases and compare-and-set transitions. Namespace staged facts by generation, parser and locator. Commit chunks with counts and digest checkpoints. Retry identical chunks idempotently. Restart parsing from the beginning for non-seekable formats, isolating incomplete generations. Disallow stale worker publication. Bound retries and route repeated failure to a terminal reason code.
- Validation requires a complete manifest. Separate recoverable review conflicts from terminal invalid input. Editing a decision produces a fresh preview. Show every excluded row with reason. Reject unresolved dependencies or unexplained totals. A disconnected evidence-only group may be acknowledged separately, never silently skipped.
- Cancellation and expiry serialize on the batch, invalidate outstanding leases and deny further access. Cancellation during confirmation waits for the transaction result. Confirmed history is immutable. Unconfirmed data follows the purge schedule.

### Confirmation and visibility

1. A steward explicitly accepts a displayed revision and submits batch, revision, digest and a stable request UUID. Server derives actor, source, authorization and canonical values. No client-supplied posting list. Scope the unique receipt by account and request, binding actor, batch and digest. Permit one successful confirmation per batch. A different payload for a used key fails.
2. Follow 6A.10. Precheck protected access, lock all affected parent accounts in UUID order, then current relevant memberships in UUID order. Recheck AAL2, active membership, stewardship, ownership, privacy and account state in fresh statements. Follow a common order for dependent version rows, batches by UUID, claims by key and affected ledger roots. No worker holding a batch lock may then seek a parent. Grant mutations retain their existing grant-last order. Reauthorize before returning even a retry receipt.
3. Under those locks, return an identical committed receipt if present. Otherwise compare immutable generation, reviewed exceptions, expiry, mappings, claims, correction tips, portfolio and policy versions. All manual and imported writers must participate in version invalidation. Require a new preview on change. Recheck all invariants inside the transaction. Do not trust an earlier client simulation.
4. Use a single audited server-side transaction over the existing canonical validation and posting path. Preserve source control, 6A.9 claims and paired-transfer constraints. Post in verified economic order, check backdated effects through the full later history and validate final cash, lot and ownership consistency. Persist evidence links, counts, decision audit, invalidation version, receipt and purge request together. An error rolls all of these back. No independent HTTP calls per event.
5. On timeout, deadlock, lost reply or disconnect, read authorized receipt/status before retry. Retry only an unchanged authorized revision under the same key after bounded backoff. Rejection leaves zero new financial effects. Record failure separately without overwriting a concurrent success. Cancellation never reverses confirmed events.
6. Readers must see one committed version across ledger, summaries and paginated history. Use a single snapshot per read and a version fence across requests. If dependencies change, discard mixed results and reload. No early UI publication of preview totals. Keep history and evidence decisions inspectable by authorized stewards after raw data expires.

Chunking lowers staging memory but cannot shorten an atomic ledger write by exposing intermediate portfolios. Set row, statement-time, lock-wait and transaction limits only after representative database tests. Initially disable confirmations above the verified bound. No implicit batch splitting. Any future versioned shadow publication model needs separate review of claims, concurrent writes, visibility and recovery.
