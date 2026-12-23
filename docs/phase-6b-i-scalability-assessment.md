# 6B-I.0 • Readiness and scale

Phase 6B is accepted with conditions. This assessment covers the manual application at 7a79edb. No report ingestion or migration ran.

## Deployment evidence

The 6B migration process refreshed local recovery evidence too late. The repository wrapper now runs a read-only preflight before each migration or function preview and repeats it after confirmation immediately before apply. It pins the configured map to the approved development project through the backup target guard and checks the local primary marker shape. Invalid targets, malformed metadata and read failures other than absence stop deployment. Only configuration and marker presence flags are reported.

`node scripts/supabase-targets.mjs functions --target development --dry-run` reported both flags false. Only synthetic development is permitted. A marker cannot prove freshness, archive integrity, independent devices, a successful restore or operational approval. Direct CLI invocations lack this guard. Use the wrapper, record both checks in deployment notes and keep the existing two-copy and recovery approval gate. No sweep, backup, retention, key or production operation ran. Local tests include target refusal, missing, malformed and populated evidence.

## Reproducible local measurements

Node 24.12.0 on arm64 macOS. Run `node --expose-gc scripts/ledger-scale.mjs` and `node scripts/ledger-query-scale.mjs`. Each cell is the median of three runs after a 100-event warmup. Timings in milliseconds, descriptive only.

| Events | JSON bytes | Parse | Shared replay | Heap change MiB | SQL full | SQL first 100 |
| -----: | ---------: | ----: | ------------: | --------------: | -------: | ------------: |
|  1,000 |     346070 |  0.80 |          3.10 |            4.74 |     1.63 |          0.26 |
| 10,000 |    3491570 |  9.80 |         23.17 |           19.45 |    15.60 |          0.47 |
| 50,000 |   17591570 | 48.89 |         82.37 |           51.53 |    67.99 |          0.50 |

Replay uses one INR deposit then alternating single-unit buys and sales, one holding and one date with deterministic input order. It checks cash and final quantity. Heap change measures parse plus replay after forced GC, excluding prebuilt input, without measuring peak RSS. A favourable short FIFO queue understates accumulation risk. Re-sorting lots on acquisition and shifting consumed lots can become quadratic across long histories. Replaying the entire history per inserted row would also multiply work. Measure long open queues, backdated corrections, transfers and many instruments separately.

SQL uses in-memory PGlite, one indexed four-column temporary table, ordered JSON aggregation including result decoding. It isolates response size. It excludes the deployed RPC's nested lines and charges, RLS, network, hosted plans, lock waits and write validation. Do not add these timings to replay or extrapolate service capacity.

## Read path and import prerequisites

- The ledger RPC aggregates all events ordered by trade date and sequence, with numbered legs. The investment_order index supports that key within an account. The holding lines index supports account/holding lookup. Check event and charge joins with representative query plans before adding indexes. The execution registry is for integrity, not pagination.
- loadEquity makes four catalogue and seven detail requests without a common snapshot. Lists can hit API limits independently. Date-only price and listing orders need deterministic tie breakers. Repeated quote and valuation filtering per holding scales poorly.
- Use authorized keyset pages by account and (trade_date, seq), plus unique tie breakers on other lists. Pin a version covering all relevant changes including backdated corrections, ownership, instruments and valuations. Return summaries and first page together from one consistent read. Reject subsequent page requests on version change and restart. A maximum date alone misses backfills. Never calculate totals from a history page.
- Android maps every lot, transaction, operation choice and listing into a ScrollView. Large histories would allocate native views and JS objects beyond the replay heap. Virtualize rows, search replacement candidates server-side and defer lot details. Profile frame times, memory, focus reloads and scroll on representative Android hardware and browser before raising limits. No measured mobile frame rate or hosted load test.
- Stage in bounded chunks outside the ledger. Confirm only a bounded, fully validated batch in one transaction. Benchmark full invariant checks, rollback, simultaneous manual edits and reader snapshots on synthetic histories before selecting a write limit. Reject oversize confirmations pending review. Never loop through separately committed per-row RPCs.

## Signed-in walkthrough

Two fictional members used real development sessions with TOTP. The Chrome run used Playwright against the local Next development server. The production-mode localhost HTTP attempt failed loading assets after MFA. No production environment was involved. The Android run used a local API 36.1 emulator and debug APK with the Hermes bundle embedded for QA after Metro failed to connect. Display density was reduced to exercise long forms. These are interactive form tests, not release, visual accessibility, iOS or physical-device certification.

Chrome created a private demat account, created and selected an ETF with NSE and BSE listings, opened 10 units at ₹900 with a historical date, deposited ₹5,000, bought 10 at ₹100 with ₹10 classified across brokerage, GST, STT, stamp, exchange and SEBI, and sold four at ₹125 with ₹5 brokerage. Saved a ₹100 dividend with ₹10 withheld, 2-for-1 split and inverse, 1-for-1 bonus, two rights units at ₹40 and full ₹50 net reinvestment into one unit. Corrected a ₹50 withdrawal to ₹60 then reversed it. Saved ₹60 family price and ₹62 private override, beneficial 60/40 and legal 80/20, shared, granted view, revoked and returned to private.

Reload showed 35 units, ₹1,658 remaining cost, ₹113 realized, ₹4,495 cash, ₹2,170 override, reinvestment and reversal history and both splits of ownership. Android independently displayed that joint owner's account with ₹140 net income, ₹15 trade charges, ₹512 unrealized and FIFO details. Joint ownership independently permits visibility, so this is not evidence of denial after revocation.

Android then created its own private demat account, created and selected a separate NSE equity and repeated the opening, funding, classified purchase and sale, both dividend modes, split, consolidation, bonus, rights, family quote and private override with the same economics. Corrected a ₹20 withdrawal to ₹30 and reversed it. Set beneficial ownership, switched to shared, granted view, revoked it, returned to private and changed legal ownership. First submissions of the valuation and both privacy changes produced generic save errors. Reconfirming each form succeeded. Cause undetermined. Verify first-submit reliability and provide safe retry diagnostics before relying on this flow for imports.

Refresh confirmed private state, legal 20/80 and beneficial 40/60 in web-member/mobile-member order, 35 units, manual override, ₹1,658 cost, ₹2,170 value, ₹113 realized, ₹512 unrealized, ₹140 net income, ₹15 charges, ₹4,495 cash, six FIFO fragments, reinvestment, both withdrawal entries and two reversal records. No grant recipient denial test in this walkthrough. No claim of a new hosted regression suite run. Local `npm run check` passed 428 tests in 45 files.
