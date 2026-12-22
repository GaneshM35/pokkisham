# Phase 5D.3 implementation report

**Web reminder experience.**

Development only. Production was not contacted. Synthetic data only. Android reminder screens, scheduling and in-app notifications were not started.

Date: 22 December 2026.

## Verdict

**PASS WITH CONDITIONS**

The web Calendar is unlocked and uses authorized live reminders. Completing a generated reminder left the source document dates unchanged. `npm run check` passed (373 tests). `npm run test:hosted` passed (51 tests). Signed-in browser QA used a synthetic development account.

Conditions:

- Android reminder screens are still Phase 5D.4
- iOS remains unverified
- Scheduling and in-app notifications remain Phase 5D.5
- Real family data remains blocked by the backup gate

## What changed

- Unlocked Calendar on web without unlocking Investments, Insurance or Reports
- Added list, month, detail, create and edit screens for reminders
- Standalone reminders can be created, edited, completed, dismissed, cancelled, reopened and shared
- Generated document reminders keep their source label; the UI shows the live document title only after the document can be read
- Completing a reminder does not change the source document
- Assignment is shown as responsibility, not access
- Overview sample reminders were replaced with authorized live reminders. Financial overview figures remain labelled sample data
- Due dates stay calendar dates. Family timezone decides what “today” means

## Evidence

| Check                       | Result                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| Local tests                 | `npm run check` — 373 passed                                                                       |
| Hosted tests                | `npm run test:hosted` — 51 passed                                                                  |
| Unauthenticated `/calendar` | Redirected to sign-in                                                                              |
| MFA                         | Calendar stayed locked until a current authenticator code                                          |
| Generated reminders         | Private synthetic passport produced expiry and renewal rows with live titles                       |
| Completion                  | Renewal reminder completed; document expiry `28 Dec 2026` and renewal `26 Dec 2026` were unchanged |
| Create                      | Standalone tax reminder due `2026-12-31` appeared as upcoming                                      |
| Overview                    | Live authorized reminders replaced sample reminder titles                                          |
| History                     | Completed renewal reminder remained visible                                                        |
| Navigation                  | Calendar available; Investments still a placeholder                                                |
| Production                  | Untouched                                                                                          |
| `pg_cron`                   | Still disabled                                                                                     |

## Known limitations

- Android Calendar is still locked until 5D.4
- Family reminder settings UI is deferred to 5D.5
- Notifications are not delivered yet
- iOS remains unverified
- Synthetic reminder rows from QA are kept, like documents, because reminders are never deleted

## Next

Phase 5D.4 — Android reminder experience. Do not claim iOS verification without a device or simulator pass.
