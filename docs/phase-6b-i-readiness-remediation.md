# Phase 6B-I.R • Import readiness remediation

Approved scope is broker-independent readiness only. Preserve 50f9761, 77f613d and 8a238db. No upload, parser, restoration or Phase 6C implementation.

## Android save investigation

The old catch-all obscured local validation, server refusals and uncertain network outcomes. The application now separates required fields, permission and session errors, duplicate records and unconfirmed outcomes using safe messages. Unknown outcomes refresh the authorized view before another submission. There is no automatic write retry. A synchronous in-flight guard complements button disabling. Confirmed writes and refresh failures have separate messages. Financial requests retain the canonical idempotency keys and execution registry.

The shared form suite passed three tests including simulated failures and RPC call counts. This verifies classification, not the cause of the earlier observed failures.

With only error classification and the duplicate-submit guard added, the API 36.1 emulator reproduced a private valuation refusal. The shared form reported missing Source before issuing an RPC. Reopening confirmation without editing anything succeeded. The previous press callback captured React state before the last option had rendered. The earlier generic alert alone cannot establish why every historical failure occurred. Four privacy changes in this diagnostic run succeeded, so the previous privacy failure was not independently reproduced. Both forms used the same state path. No evidence established a database, session or transport fault for the reproduced failure.

The final form updates a draft synchronously, captures an immutable reference at review and rejects a confirmation after an edit, focus loss or session view change. Only the latest reload may update the view. Both privacy changes and valuations are read back from the authorized database view. An uncertain response does not imply a failed write. Confirmed valuations are historical observations, so never replay an uncertain valuation blindly.

### Interactive evidence

Signed in with a fresh synthetic member and TOTP on the isolated emulator. Created a private demat account, family equity and ten-unit opening. The initial automation lost the foreground once and resumed from the signed-in overview. An emulator storage error required removing the temporary debug package while retaining emulator data and reinstalling it. Metro was unnecessary with the locally embedded Hermes bundle. No bypass of MFA.

Two post-fix runs entered separate dated overrides, ₹63 × 10 and ₹64 × 10. The first confirmations returned Saved and refreshed totals of ₹630 and ₹640. In both runs shared and private each saved on the first attempt and the reloaded account displayed each target privacy. No automatic retry. See [emulator timing and scale limits](phase-6b-i-scalability-assessment.md). After adding long-choice virtualization, a third run on the final APK confirmed ₹65 × 10 = ₹650 and shared then private on the first attempt. The install ran out of emulator storage again. A fresh ephemeral instance, completion of boot and relaunch after losing foreground were needed before entering the forms. Both synthetic users were signed out. The temporary credential files were removed. Synthetic records remain in development.

## Read consistency and migration

Applied only 20261225050000_equity_snapshot.sql to the allowlisted Tokyo development project. The wrapper previewed only that version. Both preview and pre-apply checks showed no secondary location and no primary marker. No operational approval, backup changes, seeds or role changes. The CLI environment label is not the repository environment identifier.

- equity_snapshot uses invoker rights, existing RLS and one stable SQL statement snapshot for accounts, catalogue, people, price evidence, ownership, grants and the initial ledger page. It returns no detail for unavailable accounts.
- investment_page repeats protected-session and visibility checks before cursor handling. It exposes the existing financial projection, never raw request bodies or global sequence numbers. Cursor IDs resolve inside the selected account. Order is trade date then immutable sequence. The latest appended event UUID is the ledger revision because existing writers serialize on the account before sequence assignment. Corrections, reversals and historical backfills append new events. Preserve this convention for every future writer.
- All non-ledger facts stay pinned to the initial response. A concurrent metadata edit is visible on refresh. Account access is rechecked on every continuation. A changed ledger invalidates continuation. The client abandons the read on errors, stale revision or nonadvancing cursors. It computes holdings once, only after the last page. No checkpoint or parallel calculation engine.
- Maximum 250 events per page, default 200. Serialized SQL JSON limits are 2 MiB per page and 4 MiB per initial snapshot. Oversize reads fail closed. Added indexes for charge lookup and most recent account append. Legacy investment_ledger remains available for compatibility. No financial write path, registry, ownership or sharing rule changed.
- Existing permission tests passed on disposable network-isolated PostgreSQL 17. A new two-session case saw the original second event while an append was pending, rejected the stale cursor after commit and denied the reader after privacy revocation. Tests also cover backdating, same-day ties, cursor boundaries, AAL1, admin denial, invalid limits and incomplete client reads.

## Verification and disposition

**PASS WITH CONDITIONS** for broker-independent remediation. Broker-specific implementation remains **BLOCKED BY MISSING REPORT SPECIFICATIONS**.

- Local `npm run check` passed formatting, lint, workspace type checks and 432 tests in 45 files. Earlier runs found a nullable FlatList footer type and render-time ref lint warnings. The footer now uses undefined for absence and choices use JSX event handlers. The final Android export and offline debug build succeeded.
- The first development `npm run test:hosted` passed 57 of 58. The added test supplied the pre-purchase view as the source of holding choices for a later valuation. Required Holding validation correctly refused it. The test now uses the current view. Full rerun passed 58 of 58 across six suites, including the schema fingerprint, financial writes, pricing, both privacy transitions, authorization and existing document and reminder checks.
- Local PGlite walked 1,000, 10,000 and 50,000 synthetic deposit events. Mixed replay exercised partial sales, corrections, transfers and long FIFO histories independently. Hosted functional correctness and small-account emulator checks do not certify production capacity. Full replay remains linear in memory for typical inputs. Legacy web presentation still renders all history. No iOS or physical device certification.
- No production access, real financial data, parser, external processing, remote push or change to recovery approval. Keep the two-copy gate closed. Before implementation, review the [evidence register](phase-6b-i-report-format-register.md), [offline template procedure](zerodha-report-download-and-sanitization-guide.md) and [decision 24](phase-6-investment-architecture-assessment.md). No automatic restoration, aggregate fee allocation or original retention approval. Await owner review.

Local implementation commits are d735937 (outcome handling), 1bd36b4 (snapshot, draft, scale and tests) and f10640a (architecture and guide).
