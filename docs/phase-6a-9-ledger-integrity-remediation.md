# Phase 6A.9 ledger integrity remediation

22 December 2026 · Synthetic development only

## Original defect and reproduction

The partial unique index in [the original ledger migration](../backend/supabase/migrations/20261224160000_investment_ledger.sql#L23-L24) excludes every row with a replacement target. The correction RPC reverses the old event and posts a new one. A fresh request key bypassed retry matching and the replacement escaped the index. Account serialization prevented simultaneous edits but allowed this sequence even with a single writer. Both surviving buys then counted in cash, holdings and lots.

Before the fix, using the local database harness and the posting RPC, fund INR 10,000 and buy 10 units at 100 under EXEC-A and 5 at 100 under EXEC-B. Correct B to a second copy of A using a new request key. The RPC accepted it. Active references fell from two distinct values to one while shares rose from 15 to 20 and cash fell from 8,500 to 8,000. A duplicate deposit through correction also succeeded. The same gap covered withdrawals, sales and opening positions.

Reversals have no economic lines or external identity. Transfers use paired events and a separate RPC without a caller-supplied execution reference. They require both accounts to be managed, lock them in UUID order, enforce family and currency boundaries and carry WAC and FIFO fragments. The ordinary RPC cannot correct either leg. Transfer history checks constrain changes to earlier postings. This change leaves paired reversal and transfer retry semantics intact.

## Decision 22 and enforcement

- Each posting has its own immutable event UUID. A request key is scoped to the account and protects identical retries. A changed payload cannot reuse the key.
- A replacement points to its immediate predecessor. Following these links yields a single original event UUID. Each predecessor can have at most one reversal and one replacement through existing unique constraints. A reversal must target an earlier non-reversal in the same account on the original trade date. A replacement requires an intervening reversal with matching actor and request, the same account and source, and a non-transfer predecessor. The increasing sequence prevents cycles. Only unreversed economic events enter replay.
- [The additive migration](../backend/supabase/migrations/20261224190000_investment_execution_identity.sql) reserves each tuple of account, server-controlled source and exact external reference for one root in private.investment_execution_claims. A composite foreign key binds the root to its family and account. References are case-sensitive ASCII strings of 1–128 characters, starting alphanumeric and continuing with alphanumerics or `._:/-`. Omission is allowed for unidentified manual entries. Explicit null, other JSON types, whitespace and stripping a known identity are rejected.
- Corrections can retain an identifier, adopt an unused one and return to an earlier alias in the chain. All aliases remain reserved even after outright reversal. This conservative rule prevents accidental re-entry from overlapping reports. It also means a mistyped identifier cannot subsequently be reassigned to another root by normal posting.
- The migration locks event writes during recursive backfill and trigger installation in one transaction. Repeated aliases within a root collapse. Conflicts across roots abort without picking a winner. No prior migrations or historical events were changed.
- The posting RPC locks the account. The after-insert trigger arbitrates through a unique primary key even for concurrent inserts. On conflict only the same root may proceed. A different root fails with SQLSTATE 23505. Failed statements roll back the reversal, replacement, claims, lines, charges and audit effects together. Retry callers must reuse the original key and payload.
- Authorization remains at the RPC and RLS boundaries. The registry has RLS enabled, no client grants and an immutability trigger. The definer trigger has an empty search path, qualified relations and no direct execute grant to application roles. Private records still require authorized access and verified TOTP at AAL2. Neither Family Admin status nor ownership shares confer access.

A preflight lookup alone races. A root-only index misses replacements. Unconditional event uniqueness blocks legitimate corrections. Mutable active flags change posted history. Releasing reversed claims allows a later overlapping file to reintroduce a trade. A global trade ID would conflate independent accounts.

## Financial regression

Synthetic INR amounts. A constant mark of 100 measures the 60% beneficial share independently of cost. The other 40% conveys no access. The defective row shows the arithmetic consequence of the reproduced quantity and cash. The corrected path uses shared decimal replay and lot IDs.

| State                                            | Units |  Cash | Remaining cost | WAC | FIFO units / cost           | Realized | 60% exposure |
| ------------------------------------------------ | ----: | ----: | -------------: | --: | --------------------------- | -------: | -----------: |
| Original A and B                                 |    15 |  8500 |           1500 | 100 | A 10/1000, B 5/500          |        0 |          900 |
| Old defective duplicate                          |    20 |  8000 |           2000 | 100 | Two A executions of 10/1000 |        0 |         1200 |
| Same attempt rejected after fix                  |    15 |  8500 |           1500 | 100 | Original A and B            |        0 |          900 |
| B corrected to 5 at 130, including alias changes |    15 |  8350 |           1650 | 110 | A 10/1000, latest B 5/650   |        0 |          900 |
| Sell 12 for 1800 with fee 10                     |     3 | 10140 |            330 | 110 | Latest B 3/390              |      470 |          180 |
| Reverse sale and latest B                        |    10 |  9000 |           1000 | 100 | Original A 10/1000          |        0 |          600 |

The sale realizes 1800 − 10 − 12 × 110 = 470. FIFO preserves the remaining purchase lineage separately from the weighted-average book cost. Unknown acquisition cost stays unknown.

## Verification record

1. Reproduced the two failures above before changing the schema.
2. [Local posting tests](../backend/database/tests/investments.test.ts) cover all five kinds, duplicate originals and replacements, successive corrections, superseded targets, alias retention, reversal reuse, malformed and missing references, independent accounts, retry equality, overdraw rollback, unchanged ledger and audit state, unrelated families, private admin denial, AAL1 and loss of verified MFA. [Upgrade tests](../backend/database/tests/investment-upgrade.test.ts) exercise legitimate history and a conflicting pre-migration dataset with rollback. Targeted `npm test -- investment catalog.test` passed 46 tests. Full `npm run check` passed 416 tests across 43 files. A console lint warning was removed.
3. Ran `node scripts/audit-investment-ledger.mjs --target development` before deployment and again before retry. Both read-only snapshots returned one account, one event, one active event, zero open holdings and zero failures. No historical repair was needed. The [audit](../backend/database/hosted/ledger-integrity.sql) checks references, replacement chains, reversals, cash and quantity prefixes, transfers, weighted cost and remaining lot quantities. Basis comparisons use 24 decimal places. The initial hosted dataset had no open securities, so local populated fixtures also exercise these checks.
4. The first development push failed at the initial table lock (25P01). The migration remained pending with the original 21 migrations intact. Added explicit transaction boundaries to the still-unapplied file, repeated local tests, audit and preview, then applied only version 20261224190000 with `npm run db:push -- --target development`. The isolated hosted schema fingerprint test passed against all 22 migrations.
5. `npm run test:hosted` passed 57 tests across six files on development, including security checks. [Concurrent HTTP tests](../backend/database/hosted/investment-races.ts) sent two independent requests per race. Duplicate creates, different corrections claiming one alias and a correction racing a create each yielded one success and one 23505. Two corrections of one target yielded one success and one stale-target denial (42501). Each pair checked replay and ownership. Dispatch timing cannot guarantee every possible interleaving. The database constraints enforce exclusivity regardless of scheduling.
6. Repeated the read-only audit after hosted tests. Three accounts, 13 events, seven active events, one open holding and zero failures. `node scripts/audit-investment-ledger.mjs --target development --claims` independently rebuilt the expected identity set from history and compared both directions against the six stored claims. Zero discrepancies.
7. Final review traced account authorization before retry lookup and target access, transactional rollback on denial, predecessor uniqueness, concurrent conflict handling, registry privileges and RLS. No unresolved financial integrity, concurrency or authorization defect was found in the reviewed paths.

## Import boundary and verdict

**PASS** for Phase 6A.9 on synthetic development. Stop for review before 6B.

[Decision 21](phase-6b-i-zerodha-report-design.md) from commit `6c3f9c3` remains in force. Current RPCs set the source to manual. Identical references across independent accounts are allowed. Missing identifiers, different spellings or different source namespaces cannot establish economic equivalence by themselves. Never deduplicate by amount alone. A future adapter must bind the verified broker account and broker namespace, determine any additional execution key components such as segment, exchange or date from verified formats, and reuse a canonical identity across report types and overlapping periods. Link supporting evidence to existing events and reconcile ambiguous manual matches before confirmation. No Zerodha schema, parser or upload support was implemented.

The operational two-copy backup and recovery gate remains closed. No real reports, production operations, paid services or backup changes. Phase 6B requires fresh explicit approval and 6B-I separately requires scope and parser contract review.
