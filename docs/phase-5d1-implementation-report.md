# Phase 5D.1 implementation report

**Database and secure reminder foundation.**

Development only. Production was not contacted. Synthetic data only. No paid services. `pg_cron` was not enabled. No scheduler, notification delivery, Calendar unlock, or web/Android reminder UI was added. Backup architecture was not changed. Phase 5D.2 was not started.

Date: 22 December 2026.

## Verdict

**PASS**

The reminder schema, RLS, MFA gate, lifecycle RPCs and document-date foundation are in place on the development project. `npm run check` passed (361 tests). `npm run test:hosted` passed (50 tests). Remaining work belongs to later Phase 5D milestones.

## Scope

| Item          | Result                                                            |
| ------------- | ----------------------------------------------------------------- |
| Environment   | Local embedded Postgres and hosted **development** (`twtz…hqn`)   |
| Data          | Synthetic only                                                    |
| Production    | Not contacted. No production project exists as an approved target |
| UI            | Unchanged. Calendar remains locked                                |
| Scheduling    | Not implemented. `pg_cron` remains disabled                       |
| Notifications | Not implemented                                                   |

The Supabase CLI still labels the existing project “production”. That is Supabase’s name for the default branch. The explicit target was development. See `docs/operations/environments.md`.

## 1. Database schema

Reminders are independent family records. A source document is optional.

| Table                            | Purpose                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `family_reminder_settings`       | Per-family timezone, due-soon window and notice hour                                                         |
| `family_reminder_notice_offsets` | Configurable family default offsets                                                                          |
| `reminders`                      | Title, kind, date-only `due_on`, optional `due_time`, timezone, privacy, manager, assignee, stored lifecycle |
| `reminder_owners`                | Legal owners, ended rather than deleted                                                                      |
| `reminder_notice_offsets`        | Per-reminder notice schedule                                                                                 |

Source links use a constrained document foreign key, not an unconstrained polymorphic id:

- `source_type = 'document'`
- `source_document_id` with `(source_document_id, family_id) → documents (id, family_id)`
- `source_event` is `expiry` or `renewal`

Later source types can add their own typed foreign keys. `replaces_reminder_id` keeps replacement lineage. Reminders are cancelled, never deleted.

A notifications table was not added. Delivery belongs to Phase 5D.5.

Default family values, stored on the settings row rather than hardcoded in application reads:

- timezone `Asia/Kolkata`
- due-soon window 7 days
- notice offsets 30, 15, 7, 3, 1 and 0
- notice hour 9, reserved for later scheduling

## 2. Migrations created

| Migration                                    | Purpose                                                                      |
| -------------------------------------------- | ---------------------------------------------------------------------------- |
| `20261224100000_reminder_foundation.sql`     | Tables, RLS, RPCs, document sync foundation                                  |
| `20261224110000_reminder_login_deletion.sql` | Allow account deletion to clear reminder actor ids without rewriting history |

Existing deployed migrations were not edited. Both new migrations were applied to development only.

## 3. RPC functions

| RPC                                                                     | Rule                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `create_reminder`                                                       | Standalone only. Caller becomes manager. Default privacy `private`                    |
| `update_reminder`                                                       | Open reminders only. Generated reminders keep their source label and kind             |
| `reschedule_reminder`                                                   | Standalone open reminders. Document reminders follow document dates                   |
| `complete_reminder`                                                     | Editor, or the assignee if they can already view. Does not change the source document |
| `dismiss_reminder`                                                      | Anyone who can view                                                                   |
| `reopen_reminder`                                                       | Steward. Completed or dismissed returns to open                                       |
| `cancel_reminder`                                                       | Steward. Standalone only. Generated reminders cancel through document date/archive    |
| `set_reminder_privacy` / `set_reminder_owners` / `set_reminder_manager` | Steward. Standalone only                                                              |
| `update_family_reminder_settings`                                       | `manage_family`                                                                       |
| Reads                                                                   | `SELECT` through RLS                                                                  |

Ordinary editing cannot overwrite a completed, dismissed or cancelled reminder. Cancelled rows remain as history.

## 4. RLS and authorization design

The existing record model is reused. There is no Family Admin override.

- Every reminder table has RLS and the restrictive protected-session policy.
- Clients have `SELECT` only. Writes go through security-definer RPCs with `search_path = ''`.
- Standalone visibility uses `can_view_record` / `can_edit_record` with reminder owners and grants.
- Document-linked reminders follow current document visibility. A document grant is enough. A reminder grant cannot widen access, and granting a generated reminder is refused.
- Assignment does not grant viewing permission. The assignee must already be able to view the reminder.
- Removed members lose access on the next query. Cross-family reads return no rows.
- `record_manager_id`, `record_owner_ids` and `record_access_state` now include reminders, so owner-link confirmation and sharing RPCs work.
- AAL1 sessions and sessions whose TOTP factor was removed see no reminder rows and cannot call reminder RPCs.

Search and counts are ordinary RLS queries, so hidden titles never appear.

## 5. Lifecycle implementation

Stored lifecycle: `open`, `completed`, `dismissed`, `cancelled`.

Calculated display status, not stored: `upcoming`, `due_soon`, `due_today`, `overdue`. A passed date never auto-completes.

Database triggers refuse reminder deletion, identity changes, illegal transitions, and in-place edits of finished rows. Account deletion may clear actor user ids to null, matching documents.

## 6. Document integration foundation

`expires_on` and `renewal_on` generate two independent reminders when both dates are set. Generated rows store a generic label (`Document expiry` / `Document renewal`), not the document title.

Date-change rule:

1. Keep the previous reminder row.
2. If it is still open, cancel it with `source_date_changed`.
3. Insert a new open reminder whose `replaces_reminder_id` points at the old row.

Clearing a date cancels the matching open reminder with `source_date_cleared`. Archiving cancels open generated reminders with `source_archived`. Completing a reminder does not change document dates or versions. Reserving a new document version does not change reminder history.

Privacy, manager and owners of open generated reminders stay in lockstep with the document. One open reminder per document event is enforced by a unique index.

Existing documents that already have dates were not backfilled. That remains Phase 5D.2.

## 7. Timezone handling

- `due_on` is a `date`. `2026-12-31` stays 31 December and is never converted through UTC.
- Family timezone lives on `family_reminder_settings`. New reminders copy that zone unless a valid IANA zone is supplied.
- “Today” for a zone is `(timezone(zone, timestamptz))::date`, which follows daylight-saving rules.
- Application helpers use `todayIn()` and `reminderDisplayStatus()`. `Asia/Kolkata` remains the default, not a hardcoded read path.

## 8. Test results

`npm run check` passed: format, lint, typecheck and **361** tests.

Local reminder coverage includes:

- settings defaults and configurable offsets
- date-only storage and timezone conversion
- lifecycle transitions, historical cancellation and replacement lineage
- duplicate open generated reminders
- owner/manager access, grants, editor limits, Family Admin denial, ungranted members, assignment without access, removal, cross-family isolation
- AAL1 denial and removed TOTP factor denial
- document expiry and renewal as separate reminders
- completion without modifying the source document
- version reservation leaving reminder history unchanged
- identifier-only audit metadata
- login deletion keeping the reminder row

Business-logic tests cover due soon, due today, overdue, and timezone boundaries including `Asia/Kolkata` around UTC midnight.

## 9. Hosted development test results

Both 5D.1 migrations are applied on development. `npm run db:status -- --target development` lists `20261224100000` and `20261224110000` as present locally and remotely.

`npm run test:hosted` passed **50/50**, including the new `hosted/reminders.test.ts` suite:

- schema fingerprint match
- private reminder hidden from Family Admin, ungranted members and another family
- assignment without access refused
- direct writes refused
- document expiry and renewal generation
- date-change history
- completion without changing document dates
- MFA required

The first hosted run found that deleting a synthetic login failed because reminder actor ids are `ON DELETE SET NULL` and the original protect trigger treated that as an identity change. The follow-up migration fixed that, matching the existing document rule. The hosted suite was then re-run and passed. Leftover synthetic logins from the failed cleanup were deleted on development.

## 10. Security review

- No administrative backdoor was added.
- Family Admin still cannot read another member’s private reminder.
- Document-linked reminders cannot be more visible than the source document.
- Assignment is not an access grant.
- Clients cannot execute private sync or member-visibility helpers.
- Audit rows store ids, kinds and reason codes, not titles or descriptions.
- `pg_cron` and `pg_net` remain disabled. Current development extensions are `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault` and `uuid-ossp`.
- No secret key was used. Hosted tests used the publishable key and the users’ own sessions.

## 11. Known limitations

- Existing documents with dates are not backfilled until Phase 5D.2.
- Scheduling, catch-up and in-app notifications are not implemented.
- Calendar and reminder screens are unchanged.
- Recurrence is reserved as an unused column.
- iOS remains unverified from earlier phases.
- Backup and restore remain unapproved, so real family data is still blocked.
- Hosted reminder rows from synthetic tests are kept, like documents, because reminders are never deleted.

## 12. Production confirmation

Production was untouched. No production project was contacted, no production configuration was changed, and no production deploy occurred. `pg_cron` was not activated. Backup infrastructure was not changed.

Stop after Phase 5D.1. Do not start Phase 5D.2 until this foundation is accepted.
