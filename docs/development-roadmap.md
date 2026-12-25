# Development roadmap

Status values: NOT STARTED, IN PROGRESS, BLOCKED, COMPLETED, COMPLETED WITH CONDITIONS.

Read [`AGENTS.md`](../AGENTS.md) before implementing new work.

## Completed foundation

| ID           | Objective                                     | Status                    |
| ------------ | --------------------------------------------- | ------------------------- |
| M1–M2        | Monorepo, auth, family workspaces, RLS        | COMPLETED                 |
| M3 / Phase 4 | MFA, backups tooling, local restore rehearsal | COMPLETED WITH CONDITIONS |
| Phase 5A–5C  | Document vault on web and Android             | COMPLETED WITH CONDITIONS |

Outstanding from earlier work: iOS unverified; operational two-copy backup pending; signed URLs remain valid until 60-second expiry; no cleanup job for expired pending uploads.

## Phase 5D — Reminders and expiry notifications

### 5D.1 Database and secure reminder foundation

- **Status:** COMPLETED
- **Objective:** Independent reminder records, lifecycle, RLS, MFA, audited RPCs
- **Evidence:** [`docs/phase-5d1-implementation-report.md`](phase-5d1-implementation-report.md). Local `npm run check` 361 tests; hosted 50 tests
- **Database:** `20261224100000_reminder_foundation.sql`, `20261224110000_reminder_login_deletion.sql`
- **Security:** Family Admin has no private override; assignment does not grant access; AAL2 required
- **Outstanding:** Backfill of existing dated documents was deferred to 5D.2
- **Next:** 5D.2

### 5D.2 Document reminder integration

- **Status:** COMPLETED
- **Objective:** Automatic expiry and renewal reminders, date-change history, duplicate prevention, backfill
- **Evidence:** [`docs/phase-5d2-implementation-report.md`](phase-5d2-implementation-report.md). Local 364 tests; hosted 51 tests
- **Database:** `20261224120000_document_reminder_integration.sql`
- **Security:** Backfill is not executable by clients. Completing a reminder still does not change the document
- **Outstanding:** Reminder UI, scheduling and notifications
- **Next:** 5D.3

### 5D.3 Web reminder experience

- **Status:** COMPLETED WITH CONDITIONS
- **Objective:** Calendar unlock, list/detail/create, complete/dismiss/cancel, live overview reminders
- **Evidence:** [`docs/phase-5d3-implementation-report.md`](phase-5d3-implementation-report.md). Local 373 tests; hosted 51 tests; signed-in web QA with a synthetic account
- **Database:** No new migration
- **Security:** Reads stay on RLS. Writes stay on audited RPCs. Family Admin still has no private override. Completing a reminder does not change the document
- **Outstanding:** Scheduling, notifications, iOS unverified
- **Next:** 5D.4

### 5D.4 Android reminder experience

- **Status:** COMPLETED WITH CONDITIONS
- **Objective:** Matching Android flows. Do not claim iOS verification without a device/simulator pass
- **Evidence:** [`docs/phase-5d4-implementation-report.md`](phase-5d4-implementation-report.md). Hosted 51 tests; Android emulator QA with a synthetic account
- **Database:** No new migration
- **Security:** Reads stay on RLS. Writes stay on audited RPCs. Family Admin still has no private override. Completing a reminder does not change the document
- **Outstanding:** Scheduling, notifications, iOS unverified
- **Next:** 5D.5

### 5D.5 Scheduling and in-app notifications

- **Status:** COMPLETED WITH CONDITIONS
- **Objective:** In-app notifications only, generic text, SQL-only `pg_cron` on development
- **Evidence:** [`docs/phase-5d5-implementation-report.md`](phase-5d5-implementation-report.md). Local 387 tests; hosted 55 tests; web and Android QA with synthetic accounts
- **Database:** `20261224130000_in_app_notifications.sql`. `pg_cron` enabled on development only, outside the migration
- **Security:** Notices store ids only. RLS requires the recipient, AAL2, current reminder visibility and an open reminder. Family Admin has no private override
- **Outstanding:** iOS unverified; production scheduling off; email/push deferred
- **Approval:** Development `pg_cron` was already approved and has been applied only to `twtznzcaqaihjwlwyhqn`
- **Next:** 5D.6

### 5D.6 Final security and cross-platform QA

- **Status:** COMPLETED WITH CONDITIONS
- **Objective:** Authorization, MFA, privacy, scheduling idempotency, web/Android consistency
- **Evidence:** [`docs/phase-5d6-final-qa-report.md`](phase-5d6-final-qa-report.md). Local 387 tests; hosted 55 tests; development RLS and cron read-back; web and Android QA from 5D.5
- **Database:** No new migration
- **Security:** Family Admin still has no private override. AAL2 remains required. Notices stay generic until the authorized reminder is opened
- **Outstanding:** iOS unverified; backup gate; production scheduling off
- **Next:** Later product milestones. Real family data remains blocked

## Phase 6 — Investment management

### 6.0 Architecture assessment

- **Status:** COMPLETED WITH CONDITIONS
- **Objective:** Design the investment module. No implementation
- **Evidence:** [`docs/phase-6-investment-architecture-assessment.md`](phase-6-investment-architecture-assessment.md), [`docs/phase-6-investment-data-dictionary.md`](phase-6-investment-data-dictionary.md), [`docs/phase-6-financial-calculation-specification.md`](phase-6-financial-calculation-specification.md), [`docs/phase-6-implementation-roadmap.md`](phase-6-implementation-roadmap.md)
- **Database:** None. Proposal only
- **Security:** Account-level privacy recommended. Family Admin still has no private override. Totals must use only visible records
- **Approved on 22 December 2026:** Revised decisions 1–20 and Phase 6A. Market-data licences not approved. Backup gate unchanged
- **Next:** 6A foundation

### 6A Foundation — COMPLETED WITH CONDITIONS

- 6A.1 completed. [Implementation contracts](phase-6a-contracts.md) refine the 20 approved decisions. Baseline check passed 387 tests.
- 6A.2–6A.8 delivered account and holding ownership, ledger, replay, transfers, valuations and verification. [Implementation report](phase-6a-implementation-report.md).
- Five migrations through `20261224180000_investment_values.sql` applied to synthetic development. Local check passed 405 tests. Hosted 52 passed plus 4 on targeted retry. New migrations must sort after this version.
- At the 6A baseline investment screens were locked and financial cards were synthetic. No production, real data, market feeds or backup changes. The 6B update below supersedes this baseline.

### 6A.9 Ledger integrity remediation — COMPLETED

[Remediation review](phase-6a-9-ledger-integrity-remediation.md). Migration `20261224190000_investment_execution_identity.sql` on synthetic development. Accepted at `99797ae`.

### 6A.10 Permission lifecycle — COMPLETED

[Remediation and foundation checklist](phase-6a-10-authorization-concurrency-remediation.md). Migration `20261224200000_permission_lifecycle.sql` on synthetic development. Local 417 and hosted 57 passed. Independent PostgreSQL transaction schedules passed. Accepted at `f893afb`.

### 6B Indian equities and ETFs — COMPLETED WITH CONDITIONS

Approved 23 December 2026. [Contracts](phase-6b-contracts.md) and [implementation report](phase-6b-implementation-report.md). Manual INR demat workflows on web and Android, development migrations through 20261225040000. Accepted with conditions. See [signed-in QA, deployment preflight and scale measurements](phase-6b-i-scalability-assessment.md). Operational recovery and iOS remain outstanding. Overview uses samples. No import implementation or 6C without explicit approval.

### 6B-I Zerodha Report Import and Reconciliation — DESIGN ONLY

The owner accepted .0 readiness, .1 public research and .2 architecture in principle. [Research register](phase-6b-i-report-format-register.md) and [implementation prerequisites](phase-6b-i-implementation-roadmap.md) document the outstanding schema and approval gates. Only the P1 structural reader below is approved.

Permanent [decision 21](phase-6b-i-zerodha-report-design.md) requires file-based ingestion without broker API access. Zerodha Console first. Further implementation requires reviewed scope and versioned contracts.

### 6B-I.R — Broker-independent readiness remediation

[Remediation report](phase-6b-i-readiness-remediation.md) and [scale evidence](phase-6b-i-scalability-assessment.md). Additive development migration 20261225050000. Android save handling, bounded revision-checked reads and list virtualization. [Decision 24](phase-6-investment-architecture-assessment.md) records outstanding approval gates. The [offline template guide](zerodha-report-download-and-sanitization-guide.md) covers owner-only preparation. Accepted with conditions. No parser, report upload or Phase 6C approval.

### 6B-I.S — Specification verification

[Equity tradebook CSV](phase-6b-i-report-specification-verification.md) partially verified from one fictional template. Additional evidence needed for account binding, execution identity, products, charges and precision. Review other formats independently. Carry remaining scale work into the [import roadmap](phase-6b-i-implementation-roadmap.md). Structural verification accepted for P1.

### 6B-I.P1 — Structural parser completed

[EQ-CSV-01 structural parser](phase-6b-i-p1-structural-parser-report.md) accepts local fictional CSV bytes only. Financial semantics remain partially verified. Stop after P1. No upload, staging persistence, reconciliation, ledger confirmation, restoration, other adapters or 6C without approval.

### 6C–6G — NOT STARTED

6C mutual funds follows 6B-I and requires approval. Then performance, international and other investments. 6G expands file ingestion to additional brokers and broader investment products.

## Later milestones

Insurance, liabilities, live net worth, reports and production remain later work. Real family data stays blocked by the backup gate.
