# Development log

Chronological notes. No credentials or secrets.

## 2026-12-22 — Repository inspection and constitution

- Branch `main`, working tree clean, tracking `origin/main`
- Confirmed Phase 5D.1 is already implemented and reported as PASS
- Calendar remains a placeholder; overview reminders are still sample data
- Development target matches `twtznzcaqaihjwlwyhqn`. Local production target is not configured
- Created `AGENTS.md`, this log, and `docs/development-roadmap.md`
- Next implementation: Phase 5D.2 document reminder integration, including backfill and idempotent sync after completion

## 2026-12-22 — Phase 5D.2 document reminder integration

- Added idempotent sync so a completed or dismissed reminder is not recreated for the same document date
- Backfilled existing dated documents on development
- Local check: 364 tests. Hosted: 51 tests
- Development read-back: 7 dated documents, 11 open generated reminders, 0 duplicate open events
- Next: Phase 5D.3 web reminder experience

## 2026-12-22 — Phase 5D.3 web reminder experience

- Unlocked web Calendar and replaced sample overview reminders with authorized live rows
- Added list, month, detail, create, edit, complete, dismiss, cancel, reopen and sharing screens
- Browser QA with a synthetic development account: generated document reminders, completion without changing document dates, standalone create, history, MFA gate
- Local check: 373 tests. Hosted: 51 tests
- Next: Phase 5D.4 Android reminder experience

## 2026-12-22 — Phase 5D.4 Android reminder experience

- Unlocked Android Calendar and replaced sample overview reminders with authorized live rows
- Added list, month, detail, create, edit, complete, dismiss, cancel, reopen and sharing screens
- Android emulator QA with a synthetic development account: generated document reminders, completion without changing document dates, standalone create, history, Family Admin isolation
- Hosted: 51 tests. iOS was not tested
- Next: Phase 5D.5 scheduling and in-app notifications

## 2026-12-22 — Phase 5D.5 scheduling and in-app notifications

- Added identifier-only in-app notifications, a SQL materialiser, and generic web/Android notice lists
- Applied the notification migration to development only
- Enabled SQL-only `pg_cron` on development after local and hosted RLS tests. Production was not contacted. `pg_net` stayed disabled
- Local check: 387 tests. Hosted: 55 tests
- Signed-in web and Android QA: generic notices, MFA before details, Family Admin could not see a private owner notice
- Next: Phase 5D.6 final security and cross-platform QA

## 2026-12-22 — Phase 5D.6 final security and cross-platform QA

- Rechecked reminder and notification RLS, AAL2, Family Admin privacy, assignment, duplicate prevention, date-only values and scheduler idempotency
- Local check: 387 tests. Hosted: 55 tests. Development cron remained SQL-only; `pg_net` stayed disabled
- Verdict: PASS WITH CONDITIONS. iOS unverified. Production untouched. Real family data still blocked
- Next: later product milestones after the backup gate

## 2026-12-22 — Phase 6 investment architecture assessment

- Inspected the repository, financial helpers, privacy model and Phase 5D state. Working tree was clean at `83316b6`
- Wrote the investment architecture assessment, data dictionary, calculation specification and implementation roadmap
- Recommended transactions as the source of truth, investment accounts as the privacy boundary, and manual prices before any licensed feed
- No migration, application change, hosted deploy or paid service. Production untouched. Synthetic inspection only
- Next: user review. Do not start Phase 6A until the design is approved

## 2026-12-22 — Phase 6 final architecture revision

- Reviewed the four Phase 6 documents against existing privacy, MFA, money and ownership rules
- Separated account legal ownership from holding beneficial ownership
- Replaced the single-row event model with immutable headers, lines and charges
- Locked weighted-average performance cost, FIFO tax lots, cash-boundary XIRR and incomplete-data statuses
- No migration, application change, hosted deploy or database write. Production and development projects untouched
- Next: wait for explicit user approval. Do not start Phase 6A

## 2026-12-22 — Phase 6.0 approval

User approved the revised investment register and Phase 6A following assessment. Commit after each completed phase. Preserve synthetic-only development and all operational gates.

- 6A.1 — Recorded visibility, decimal, replay and correction rules in [the contracts](phase-6a-contracts.md).
- 6A.2 — add protected investment accounts and curated instruments. Local investment and catalogue suites passed 20 tests.

- 6A.3 — separate legal shares, statement holders and beneficial ownership. Local investment and catalogue suites passed 23 tests.

- 6A.4 — post and correct immutable cash and security events atomically. Local investment and catalogue suites passed 25 tests.

- 6A.5 — Decimal replay, FIFO fragments and WAC. Focused suites passed 28 tests. Replaced the direct holding fixture with the posting RPC and verified database type checking.

- 6A.6 — preserve WAC and FIFO lineage across atomic dual-steward transfers. Local investment and catalogue suites passed 29 tests.

- 6A.7 — Applied the five reviewed additive migrations on synthetic Tokyo development. Added private valuations, family quotes, joint creation, typed RPCs and authorization coverage. Local check passed 405 tests. Hosted schema fingerprint and investment concurrency passed in the main run (52 passed, 4 skipped after a transport error during notification setup). The targeted notification retry passed 4/4.

- 6A.8 — [Foundation report](phase-6a-implementation-report.md) and handover. Completed with conditions. Phase 6B is next. Keep synthetic-only operation and commit each completed phase.

## 2026-12-22 — Phase 6A.9 ledger integrity

[Remediation report](phase-6a-9-ledger-integrity-remediation.md). Verified immutable execution claims through migration 20261224190000 in synthetic development. The initial lock failed before changes and the explicit transaction retry succeeded. Local 416 passed, hosted 57 passed, both post-deployment audits clean. Stop for review. Phase 6B remains blocked.

## 2026-12-23 — Phase 6A.10 and 6B

Foundation authorization remediation accepted at `f893afb`. [Indian equity and ETF delivery report](phase-6b-implementation-report.md) records the manual ledger, screens, four migrations, verification, limits and backup readiness timing. Stop before any broker parsing or mutual fund implementation. Refresh backup readiness before future pushes.
