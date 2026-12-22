# Phase 5D.5 implementation report

**Scheduling and in-app notifications.**

Development only. Production was not contacted. Synthetic data only. Email, push, SMS and WhatsApp were not added. iOS was not tested.

Date: 22 December 2026.

## Verdict

**PASS WITH CONDITIONS**

In-app reminder notices are created by a SQL-only materialiser. The development project now runs that job through `pg_cron`. Notices store identifiers and schedule only. The apps show the approved generic sentence until the recipient opens the authorized reminder after MFA. Family Admin did not receive another member’s private notice.

Conditions:

- iOS remains unverified
- Previously delivered notices stay until the short-lived UI session ends; cancelled rows are hidden by RLS
- Real family data remains blocked by the backup gate
- Production scheduling remains off and was not configured

## What changed

- Added `public.notifications` with RLS, AAL2, recipient-only reads and no client writes
- Added `private.materialize_due_notifications()` and `public.mark_notification_read()`
- Catch-up creates only the latest due notice, not every missed offset
- Recipients are resolved from current reminder visibility. Assignment does not grant a notice
- Family timezone and notice hour decide delivery. Due dates stay date-only
- Web and Android notification lists, unread indicator, and family reminder settings
- Enabled `pg_cron` on development only after the foundation and RLS tests existed
- The migration itself does not enable Cron, so a later production push cannot start scheduling

Approved generic message:

> You have a reminder due. Open Pokkisham to view details.

## Evidence

| Check                 | Result                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Local tests           | `npm run check` — 387 passed                                                                                          |
| Hosted tests          | `npm run test:hosted` — 55 passed, development project `twtznzcaqaihjwlwyhqn`                                         |
| Development migration | `20261224130000_in_app_notifications.sql` applied with `--target development`                                         |
| Client materialiser   | `authenticated` cannot execute `private.materialize_due_notifications`                                                |
| Cron                  | `pg_cron` enabled on development. Job `pokkisham-materialize-due-notifications` every 15 minutes. Command is SQL-only |
| Cron runs             | `cron.job_run_details` recorded succeeded runs after enablement                                                       |
| `pg_net`              | Still disabled                                                                                                        |
| Idempotency           | A second materialiser run inserted 0 new rows                                                                         |
| Privacy               | Notification table has no title or body columns                                                                       |
| MFA                   | Password-only sessions could not read notices or mark them read                                                       |
| Family Admin          | Hosted and Android QA: admin saw the family-wide notice only                                                          |
| Web QA                | Generic list, open after MFA, mark read, settings save                                                                |
| Android QA            | Generic list, open after MFA, Family Admin isolation, settings visible                                                |
| Production            | Untouched                                                                                                             |
| iOS                   | Not tested                                                                                                            |

## Known limitations

- iOS remains unverified
- Email, push, SMS and WhatsApp remain deferred
- Synthetic reminder and notification rows from QA are kept when the login is removed
- Financial overview figures remain labelled sample data
- Operational two-copy backup is still pending, so real family data stays blocked

## Next

Phase 5D.6 — Final security and cross-platform QA.
