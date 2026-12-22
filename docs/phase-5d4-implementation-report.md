# Phase 5D.4 implementation report

**Android reminder experience.**

Development only. Production was not contacted. Synthetic data only. Scheduling and in-app notifications were not started. iOS was not tested.

Date: 22 December 2026.

## Verdict

**PASS WITH CONDITIONS**

Android Calendar is unlocked and uses the same authorized reminder records as the web app. Completing a generated reminder left the source document dates unchanged. Family Admin could not see another member’s private reminders. `npm run check` passed. `npm run test:hosted` passed (51 tests). Signed-in Android emulator QA used a synthetic development account.

Conditions:

- iOS remains unverified
- Scheduling and in-app notifications remain Phase 5D.5
- Family reminder settings UI is deferred to 5D.5
- Real family data remains blocked by the backup gate

## What changed

- Unlocked Calendar on Android without unlocking Investments, Insurance or Reports
- Added list, month, detail, create, edit, sharing, complete, dismiss, cancel and reopen screens
- Overview sample reminders were replaced with authorized live reminders
- Generated document reminders show the live document title only after the document can be read
- Completing a reminder does not change the source document
- Assignment is shown as responsibility, not access
- Due dates stay calendar dates. Family timezone decides what “today” means
- The More tab returns to the More list, so opening a reminder from Overview does not trap later Calendar visits

## Evidence

| Check            | Result                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------- |
| Local tests      | `npm run check` — 378 passed                                                                                    |
| Hosted tests     | `npm run test:hosted` — 51 passed                                                                               |
| Android emulator | Medium Phone API 36.1, debug app, development project                                                           |
| MFA              | Protected screens stayed behind the authenticator challenge                                                     |
| Overview         | Live `QA 5D4 passport … · renewal` and `· expiry` rows replaced sample reminder titles                          |
| Completion       | Renewal reminder completed; document expiry `28 Dec 2026` and renewal `26 Dec 2026` were unchanged              |
| Create           | Standalone tax reminder due `31 Dec 2026` appeared as upcoming                                                  |
| Month view       | December 2026 showed open items on the 28th and 31st. The completed 26th renewal was absent from the open month |
| History          | Completed renewal reminder remained visible                                                                     |
| Family Admin     | Admin overview and Calendar showed no private owner reminders                                                   |
| Navigation       | Calendar available; Investments still a placeholder                                                             |
| Production       | Untouched                                                                                                       |
| `pg_cron`        | Still disabled                                                                                                  |
| iOS              | Not tested                                                                                                      |

## Known limitations

- iOS remains unverified
- Family reminder settings UI is deferred to 5D.5
- Notifications are not delivered yet
- Synthetic reminder and document rows from QA are kept, because reminders and documents are never deleted
- Financial overview figures remain labelled sample data

## Next

Phase 5D.5 — Scheduling and in-app notifications. Enable `pg_cron` on development only, after the materialiser and RLS tests exist. Never enable production scheduling.
