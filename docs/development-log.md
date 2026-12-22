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
