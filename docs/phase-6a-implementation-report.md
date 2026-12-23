# Phase 6A investment foundation

22 December 2026 · Development only · Synthetic fixtures

## 6A.10 follow-up

[Permission lifecycle remediation and readiness review](phase-6a-10-authorization-concurrency-remediation.md) covers investment, document and reminder grants. That baseline included 23 migrations. The later [Phase 6B report](phase-6b-implementation-report.md) supersedes the screen and roadmap status here.

## 6A.9 follow-up

The original partial index excluded replacement events. [The ledger integrity remediation](phase-6a-9-ledger-integrity-remediation.md) supersedes the original uniqueness description and records the independent verification. The original results below are the 6A.1–6A.8 baseline. Phase 6B was subsequently approved after 6A.10.

## Scope and evidence

The [approved design](phase-6-investment-architecture-assessment.md) and [implementation contracts](phase-6a-contracts.md) define the foundation. This phase adds database and shared TypeScript support. The web and mobile investment screens remain locked. Financial overview cards continue to use labelled sample values.

| Migration      | Delivered                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| 20261224140000 | Family institutions, curated instruments, identifiers and listings, accounts, legal owners and access registration |
| 20261224150000 | Statement names, stable holding identity, separate beneficial owners and deferred ownership period checks          |
| 20261224160000 | Immutable postings, amount and quantity checks, settlement cash, charges, replay ordering and corrections          |
| 20261224170000 | Dual-steward transfers, basis and FIFO fragments, paired reversal and protection of dependent history              |
| 20261224180000 | Account valuations, family manual prices and dated FX quotes                                                       |

The development target was verified before deployment. The dry run listed exactly these five additive migrations and no seeds or role changes. All five applied. The earlier 16 migrations remain intact. Use only later additive migrations for fixes. If an apply fails, inspect the explicit development target, identify the last committed version, test a forward fix locally and preview again. Never reset hosted data.

## Authorization and accounting

- Investment accounts default to private. The existing record registry handles stewards, owner confirmation and access grants. Only current legal owners feed the access helper. An economic owner or statement holder gains no visibility. An additional restrictive audit policy filters investment activity by account visibility.
- Creation supports one legal owner or an initial share set. Current changes close the previous period on the database calendar date. The same set cannot change twice on one date. History cannot be rewritten. Holding shares initially copy the legal set effective on the first event date. Later changes are independent.
- The trusted operator catalogue RPC accepts public instrument metadata. It is unavailable to app roles. Users can intentionally share manual reference values with their family. An account valuation stays account-scoped. A later dated statement or override is a separate row.
- Read the ordered ledger through `investment_ledger` with one account ID. The RPC checks current visibility and returns exact decimal strings. Direct table reads expose only allowed columns. Select explicit columns and the text representations in the shared database types. Private retry payloads, ordering counters, paired account keys and parent lot identifiers stay on the server.
- `post_investment_event` accepts deposits, withdrawals, opening positions, buys, sells and linked reversals. A correction supplies the original ID and a replacement body. Its reversal and replacement succeed together. Both canceled entries remain readable. Existing transfers must be reversed as pairs. IDs and keys are account scoped for retries.
- The shared `replayInvestmentLedger` engine derives cash, WAC, realized and unrealized results and remaining FIFO fragments. Supply a complete ledger in returned order and explicit same-currency prices. Acquisition cost and current value can independently be unknown. SQL verifies transfers from posted source facts so callers cannot fabricate transferred basis. Carried basis retains extra decimal places separately from posted settlement amounts.
- Transfers require two active same-family accounts, matching currency and editing stewards on both. Writers lock in account-ID order. Transfers append after active history. Reverse dependent transfers newest first. A backdated correction cannot precede the holding ownership start.

## Tests

- `npm run check` passed formatting, lint, workspace type checking and 405 tests in 42 files.
- [Database tests](../backend/database/tests/investments.test.ts) cover authorization, MFA, membership loss, owner-link confirmation, shares, direct-write denial, valuation isolation, search, aggregation, corrections, transfer conservation, precision and idempotency.
- [Accounting tests](../packages/business-logic/src/investments.test.ts) include the worked partial sale, incomplete cost and price, invalid inputs and reversal replay. SQL integration tests replay both sides of a transfer with different FIFO and WAC bases.
- [Hosted authorization tests](../backend/database/hosted/authorization.test.ts) exercise concurrent retries through PostgREST, decimal transport, direct-write denial, Family Admin and outsider isolation.

## Hosted results

The guarded `npm run test:hosted` run on development passed 52 tests across five suites, including the schema fingerprint and concurrent posting check. A Supabase management API transport error during fixture setup skipped all four notification tests. The targeted retry `npm run test:hosted -- backend/database/hosted/notifications.test.ts` passed 4/4. All 56 checks passed across the two invocations. Hosted tests leave synthetic records and audit rows by design.

## Conditions and follow-up

- No real family data. The read-only readiness check found no operational known-good backup marker or configured secondary location. No backup or recovery changes were made. The previous local rehearsal predates this schema. Production remains off limits.
- No licensed data feeds, automated market requests, imports, tax reports or full XIRR. Coverage labels should always describe visible accounts. Avoid disclosing hidden-account existence. Portfolio, export and chart surfaces require their own authorization tests when introduced.
- INR and USD accounts settle in one currency. FX quotes are stored for later reporting. Long histories currently require full replay. No persistent derived balances or tax lots. The holding identity remains when quantity reaches zero.
- First-stage charges are a single trade fee. Product-specific income, corporate actions, classified charges and user-facing holdings are Phase 6B work. Only lineage and reserved line kinds are present for those later workflows.
- iOS remains unverified. Previously documented document-link expiry and pending-upload cleanup limitations remain.
