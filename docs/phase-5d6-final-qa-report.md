# Phase 5D.6 final QA report

**Reminders and in-app notifications: security and cross-platform QA.**

Development only. Production was not contacted. Synthetic data only. iOS was not tested. Real family data remains blocked by the backup gate.

Date: 22 December 2026.

## Verdict

**PASS WITH CONDITIONS**

Reminder authorization, MFA, private-record isolation, document-date history, scheduling idempotency and generic in-app notices held on local tests, hosted development tests, and signed-in web and Android QA. Remaining conditions are listed below.

## Scope and boundaries

| Item        | Result                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------- |
| Environment | Local tests, hosted development `twtznzcaqaihjwlwyhqn`, web at `127.0.0.1:3000`, Android emulator |
| Data        | Synthetic accounts and records only                                                               |
| Production  | Not contacted. No production deploy. No production scheduling                                     |
| iOS         | Not tested                                                                                        |
| Backup      | Operational two-copy backup still pending                                                         |

The Supabase CLI still labels the development project “production”. Commands used the explicit development ref.

## Authorization and MFA

| Check                                   | Evidence                                                                                         | Result |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ | ------ |
| RLS on reminder and notification tables | Development catalogue: RLS enabled                                                               | Pass   |
| Protected session                       | Restrictive AAL2 policy on reminders, notifications, documents and family reminder settings      | Pass   |
| Password-only access                    | Local and hosted tests: AAL1 reads empty; writes ask for the authenticator                       | Pass   |
| Family Admin privacy                    | Local, hosted, web and Android: admin could not read another member’s private reminder or notice | Pass   |
| Assignment                              | Local and hosted: assignment refused unless the member can already view                          | Pass   |
| Cross-family                            | Hosted reminder and notification tests: outsider reads empty                                     | Pass   |
| Client writes                           | Authenticated ACL on reminders, documents and notifications is read-only                         | Pass   |
| Materialiser                            | Clients cannot execute `private.materialize_due_notifications`                                   | Pass   |
| Search path                             | Security-definer reminder and notification helpers have a pinned `search_path`                   | Pass   |

## Integrity, dates and scheduling

| Check                          | Evidence                                                                                                        | Result |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------ |
| Duplicate open document events | Development query: 0 duplicate open source events                                                               | Pass   |
| Date-change history            | Local and hosted reminder tests keep cancelled history and create a replacement                                 | Pass   |
| Completing a reminder          | 5D.3 and 5D.4 QA: source document dates unchanged                                                               | Pass   |
| Date-only values               | Due dates stored and shown as calendar dates                                                                    | Pass   |
| Family-local hour              | Local notification tests: Los Angeles notices wait for 09:00 local, not 09:00 IST                               | Pass   |
| Catch-up                       | Local tests create only the latest missed notice                                                                | Pass   |
| Idempotency                    | Second materialiser run inserted 0                                                                              | Pass   |
| Closed reminders               | Development query: 0 non-cancelled notices on closed reminders                                                  | Pass   |
| Cron                           | Development job `pokkisham-materialize-due-notifications`, `*/15 * * * *`, SQL-only. 14 succeeded runs observed | Pass   |
| `pg_net`                       | Still disabled                                                                                                  | Pass   |

## Notification privacy and platforms

| Check                   | Evidence                                                                                     | Result |
| ----------------------- | -------------------------------------------------------------------------------------------- | ------ |
| Generic text            | Web and Android lists showed only `You have a reminder due. Open Pokkisham to view details.` | Pass   |
| No stored titles        | Development `notifications` columns contain no title or body                                 | Pass   |
| MFA before details      | Opening a notice required a verified authenticator session                                   | Pass   |
| Web / Android agreement | Shared generic copy; mobile helper tests agree with web authorization helpers                | Pass   |
| Calendar unlock         | Web and Android Calendar available; Investments still a placeholder                          | Pass   |
| Regression              | `npm run check` 387 passed. `npm run test:hosted` 55 passed                                  | Pass   |

## Outstanding conditions

- iOS remains unverified
- Real family financial data and documents remain prohibited until operational backup readiness
- Production `pg_cron` is not enabled
- Email, push, SMS and WhatsApp remain deferred
- Signed document URLs from Phase 5C remain usable until their short expiry
- Expired pending uploads still have no cleanup job
- Financial overview figures remain labelled sample data

## Next

Phase 5D is complete with the conditions above. Later roadmap work is investments, insurance, liabilities, live net worth, reports and imports. Real family data stays blocked.
