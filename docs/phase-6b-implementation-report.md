# Phase 6B implementation report

**PASS WITH CONDITIONS** for synthetic development. Signed-in visual QA and operational recovery remain outstanding. Stop for review before 6B-I.

6B.1 contracts committed as `4b0a545`. Baseline 47 checks passed.

## 6B.2

Family reference RPC and RLS cover dated identifiers, dual listings and cross-family rejection. Updated the catalogue test inventory after its initial failure. All 48 focused tests passed. Manual ISIN format is checked without external verification.

## 6B.3

49 focused tests passed. Retained gross and exact classified charges, excluded simultaneous legacy fee input, tested idempotent posting, cash 4585, basis 505 and realized 90. Aggregate allocations remain prohibited.

## 6B.4

50 focused tests and workspace types passed. Rights, income and ratios require execution references. Exact whole-lot splits and bonus child lines preserve performance basis. Undo subsequent actions or transfers before editing dependent history. The final QA migration below adds a single header for fully reinvested distributions. No fractional or complex actions.

## 6B.5

51 focused checks passed. Reuse family quote and steward valuation RPCs. Select the newest authorized unit price on or before the requested date, then source priority. Ignore observations before the latest split or bonus. Missing prices remain null.

## 6B.6

Web server actions recheck the workspace, choices and authorized parent. Shared commands feed existing RPCs. 88 focused checks and lint passed. Turbopack could not bind a worker port on either attempt. The local Next webpack build succeeded with the dynamic investments route.

## 6B.7

Android More opens native account, holdings, activity and entry screens using the shared contracts. Clear loaded state on blur or background. Mobile types, 84 focused checks and offline Expo Android Hermes export passed. No iOS claim.

## 6B.8

425 local tests passed. 58 hosted tests passed including the development schema fingerprint and synthetic application command workflow. Verified family exposure via apportion, transfer of split and bonus fragments and full disposal. Post-test audits found zero discrepancies.

## 6B.9 final QA

23 December 2026 · Development only · Synthetic records

### Delivered paths

Open Investments on web or More → Investments on Android. Open an INR demat account with a complete share set totaling 100%. Add an explicitly family-visible instrument with an ISIN and at least one listing. Select the account to fund it, record an opening balance, trade, transfer or enter an action. Only enter verified exact amounts. Blank opening cost means unknown. Confirm trade charges before submission. Omitted charge components are zero only with that confirmation.

The account view separates cash, dividend income, withholding, deductions and trade charges. Expand holdings on web or read the native holding cards for remaining WAC cost, value, realized and unrealized P/L, beneficial shares and FIFO fragments. Missing information stays incomplete. Use the transaction form's optional replacement field for a complete correction or choose reversal. Transfers require the destination and a paired reversal. Account settings, sharing, revocation, legal and beneficial share changes and archival use the original permission RPCs. The overview remains synthetic.

### Development migration record

| Version        | Change                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| 20261225010000 | Dated family listings, instrument visibility and holding and price scope checks                                     |
| 20261225020000 | Classified fees on the existing posting interface                                                                   |
| 20261225030000 | Widened event type check, action and income postings, replay projection, transfer basis and dependent history guard |
| 20261225040000 | Atomic fully reinvested distributions in the same posting RPC                                                       |

The first dry run listed only the first three versions. QA identified that the initial two-step reinvestment workflow did not meet the single-header calculation contract. The second preview listed only the fourth version. Both applied with `npm run db:push -- --target development` after successful checks and clean read-only audits. No seed or role changes. The project ID matched the Tokyo development allowlist despite the CLI environment label. Previously applied migrations and ledger history were untouched.

Process exception. The earlier documented backup status and synthetic-only gate were reviewed before development deployment. The roadmap calls for a fresh backup readiness check before each push. I performed that check after deployment instead. The read-only local check confirmed no known-good marker and no configured secondary location. No backup or recovery settings changed. Future deployments must refresh this evidence before preview and apply.

### Worked checks

| Synthetic operation                                                                    | Verified result                                                                                                                                         |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deposit 5000, pay 1000 plus 10 in fees, sell half for 600 less 5                       | Cash 4585, remaining WAC and FIFO cost 505, realized gain 90                                                                                            |
| Split 10 into 20, consolidate to 10, add 10 bonus units, subscribe to 2 rights for 100 | 22 units, 1100 basis, dated bonus child at zero cost                                                                                                    |
| Cash dividend 120, withholding 10, deductions 2                                        | 108 income and one cash receipt. Reversal removes both                                                                                                  |
| Reinvest 120 less 20 withholding for two units                                         | 100 net income, cost increases from 1000 to 1100, no cash change. Duplicate denied and reversal restores 10 units                                       |
| Transfer 12 of 20 units after split and bonus                                          | 200 source and 300 destination WAC cost. Destination retains 10 original and 2 bonus units with distinct dates. Selling all for 600 less 5 realizes 295 |
| Missing acquisition history, missing or stale price                                    | Unknown cost remains null. Earlier prices are dated and pre-action prices excluded. A verified zero is distinct from missing                            |

Replayed the 6A.9 identity, retry, correction, failed reversal and concurrent submission cases. The account row lock and execution claim trigger still cover every new economic event. The grant, ownership and membership regression runner also passed on isolated PostgreSQL with the first 26 migrations and again with all 27 migrations. Its first connection preceded database readiness. Retried after pg_isready. The final migration changes only the posting function, retaining its lock and authority checks.

### Verification boundaries

- Local `npm run check` passed formatting, lint, type checking and 427 tests in 45 files before final documentation. Fixed the catalogue expectation, two React Native hook lint errors, a test input type and a web test type-import lint error during development.
- The web page render test with synthetic view data checks incomplete values, activity, form availability and the empty state. Next webpack build succeeded after Turbopack worker binding failed. No signed-in browser interaction was performed.
- Android type checks, Expo Hermes export and native Gradle debug assembly passed. The sandbox blocked the Gradle cache and the offline build lacked a plugin. Retried with normal build dependency resolution. The final JavaScript export includes reinvestment. No emulator was connected for signed-in interaction. iOS was not tested.
- Both apps use the same command and projection code. The first hosted run passed 58 checks including concurrent identical purchases, synthetic ETF, split, net income, stale quote, Family Admin and unrelated-family denial. Pre-deployment audits covered 168 registered records, 25 events and 12 claims. After that run they covered 182 records, 40 events and 22 claims, with zero failures.

- The final guarded `npm run test:hosted` passed all 58 tests across six suites with the expanded reinvestment case and schema fingerprint through 27 migrations. The new distribution increased 20 units to 21, net income from 45 to 100 and left cash unchanged. All three aggregate audits returned zero failures across 196 registered records, two grants, 11 accounts, 57 ledger events, six open holdings and 33 execution claims. The final native debug build also passed offline after dependency resolution.

### Remaining limits and import readiness

Manual family listings support format checks and a conservative identity history, without exchange verification or a price feed. Operator-only legacy instruments can display as opaque curated identifiers. Catalogue selection targets family listings. The interface covers active INR demat accounts and current shares. No family net worth, tax computation, export, live return analytics or full historical portfolio reporting. The current loader uses full ledger replay and unpaginated reference queries, so large datasets need pagination and snapshot consistency work before bulk ingestion.

Only supported delivery transactions should be entered. No intraday, derivatives, aggregate charge allocation, partial reinvestment, fractional entitlements, cash in lieu, buyback, merger or demerger approximation. Ratios apply to the open lots on the supplied effective date. Historical edits before dependent actions and outbound transfers require reversing dependent history first. Manual quotes are unique per instrument, family, date and source. Account prices remain scoped to authorized readers.

Ready for review of 6B-I scope and parser contracts only. Decisions 21–23 remain mandatory. Tradebooks, contract notes, ledgers, dividends, holdings, P&L and Tax P&L, demat and corporate action evidence still need verified structures, broker account mapping, product classification, reconciliation, preview, provenance and restoration design. Never replay reversed or corrected executions automatically. No parser, upload, Kite integration, external processing or credential collection was added. No production or backup operations. Real family data remains blocked by operational recovery approval.

### Local history

| Subphase           | Commit                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Contracts          | 4b0a545                                                                                                                   |
| Listings           | f164a41                                                                                                                   |
| Trade charges      | 65983d1                                                                                                                   |
| Actions and income | 1cb59a4                                                                                                                   |
| Valuation          | 5cdaa99                                                                                                                   |
| Web                | a9a1d1d                                                                                                                   |
| Android            | d60e020                                                                                                                   |
| Verification       | 04b7138                                                                                                                   |
| Final QA           | This report's final QA commit, located with `git log -1 --format=%h -- docs/phase-6b-implementation-report.md` at handoff |
