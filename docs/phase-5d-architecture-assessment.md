# Phase 5D architecture assessment

**Reminders and expiry notifications.** Assessment and implementation plan only.

Development only. Production was not contacted. No application code, migration, Edge Function, hosted setting, or backup process was changed. Synthetic data only. Insurance and investment modules were not started. Phase 5D implementation was not started.

Date: 22 December 2026.

## Verdict

**Ready to plan implementation, with approval gates.**

Pokkisham already has document expiry and renewal dates, record privacy, MFA/AAL2, audited RPCs, and a demo reminder card. It does not yet have a reminder table, notification table, or scheduled job. The recommended first release is an independent reminder record, document-date synchronisation, web and Android reminder screens, and in-app notifications. Email, SMS, WhatsApp, and push stay later and need separate approval.

The backup and restore approval gate remains mandatory before real family data.

---

## 1. Existing architecture findings

### What already exists

| Area                 | Current state                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and privacy | Family workspaces, roles, RLS, steward sharing, no Family Admin private-record override                                                                        |
| MFA                  | `private.require_protected_session()` requires AAL2 and a live verified TOTP factor. Restrictive “Require a protected session” policies cover protected tables |
| Writes               | Clients `SELECT` only. Mutations go through `security definer` RPCs with `search_path = ''` and `private.write_audit`                                          |
| Documents            | `expires_on` and `renewal_on` are document dates. Version `effective_from` / `effective_to` are file dates only                                                |
| Document dashboard   | 30-day “Expiring soon” and “Renewal soon” windows use visible documents only. These are display lists, not reminders                                           |
| Demo overview        | Sample reminders for document expiry, premiums, FD maturity, policy renewal, and tax. Status is calculated in `packages/business-logic/src/reminders.ts`       |
| Navigation           | Web `/calendar` and mobile More → Calendar are placeholders. `APP_MODULES` lists Calendar as milestone 7. The README lists Calendar as milestone 8             |
| Scheduling           | `backend/scheduled-jobs/README.md` is a Milestone 7 placeholder. No job exists                                                                                 |
| Notifications        | Conceptual schema lists planned `reminders` and `notifications`. Neither table is migrated                                                                     |
| Edge Functions       | `document-upload` and `document-url` exist. They use the user JWT. Service role is injected by Supabase and never sent to clients                              |
| Timezone             | Apps already treat “today” as `Asia/Kolkata` through `todayIn()`. `families` has `base_currency` and no timezone column                                        |
| Backup               | Logical dumps of `public` and `private` plus Storage. Operational recovery is not approved. Free plan has no automated backups                                 |

### Document dates

From `20261222100000_document_metadata.sql` and Phase 5A:

- `expires_on` and `renewal_on` are optional dates from 1900-01-01 to 2200-12-31
- `renewal_on` must be on or before `expires_on` when both are set
- Writes go through `set_document_metadata`, which requires a protected session and `can_edit_document`
- Audit `document.metadata_updated` stores the document id only
- Uploading a new version does not change document expiry or renewal dates
- Archive hides a document from everyone except its steward. Documents are never deleted

Phase 5C.2 already recommended that later reminders use document dates, keep version dates separate, and never mark a document renewed.

### Existing reminder vocabulary

`packages/shared-types/src/activity.ts` already defines:

- kinds: `premium_due`, `policy_renewal`, `fd_maturity`, `investment_maturity`, `document_expiry`, `tax_deadline`, `other`
- statuses: `upcoming`, `due_today`, `overdue`, `completed`
- completion only when a member confirms. A passed date becomes overdue, never done

That rule should stay. The current helper has no `due_soon`, `dismissed`, or `cancelled`. Phase 5D should extend the shared helper rather than invent a second status model.

### Authorization pattern to reuse

Documents are the reference record:

- `private`, `shared`, `family`, `admin_only`
- legal owners in `document_owners`
- manager in `managed_by_member_id`
- `private.can_view_record` / `can_edit_record`
- steward-only grant and revoke
- grants require a current active same-family membership
- removing a member revokes that person’s grants
- Family Admin sees `admin_only` only when a steward chose it

A reminder that copies a private document title into a family-wide row would break this model. Reminder visibility must be derived from, or at least as strict as, the source record.

### Infrastructure actually present

Verified during this assessment, without changing anything:

| Item                       | Finding                                                                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Development project        | Existing project `twtz…hqn`. CLI still labels the default branch “production”. Target remains development                                                            |
| `pg_cron` on development   | **Not enabled.** Read-only query found `pgcrypto` only                                                                                                               |
| `pg_net` on development    | **Not enabled**                                                                                                                                                      |
| Local `config.jsonc`       | Edge runtime enabled. No Cron job configured                                                                                                                         |
| Hosted Edge Functions      | Document upload and download only                                                                                                                                    |
| Supabase Cron on free plan | Official docs say Cron is a Postgres module using `pg_cron`, available to schedule SQL or HTTP. Free plan still pauses after inactivity and has no automated backups |
| Paid services in this repo | None. Invitation email is manual because the built-in mailer is rate-limited                                                                                         |

Do not treat Cron as already running. Enabling `pg_cron` on development is a hosted configuration change and needs approval before Phase 5D.5.

### Gaps that Phase 5D must not paper over

- Overview still shows sample financial reminders. Live document windows exist only on the Documents dashboard
- iOS vault behaviour remains unverified from Phase 5C.3
- No cleanup job for expired pending document uploads
- Admins with `view_audit_log` can already see identifier-only document events. Reminder audit must stay identifier-only as well
- `identity-and-access.md` still says notifications are planned for Milestone 7

---

## 2. Recommended reminder data model

Reminders should be independent records. A source link is optional.

A premium reminder, tax deadline, or manually entered family obligation must be able to exist before insurance, investment, or liability tables exist. A document reminder should point at the document without copying the document’s privacy rules into a second, weaker place.

### `public.reminders`

| Column                                           | Purpose                                                                                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                             | Reminder id                                                                                                                        |
| `family_id`                                      | Same-family tenancy                                                                                                                |
| `title`                                          | Required for standalone reminders. For source-linked reminders, store a short label and resolve the live source title at read time |
| `description`                                    | Optional notes. Never copy document contents or file names                                                                         |
| `kind`                                           | Existing kinds, plus `document_renewal`                                                                                            |
| `due_on`                                         | Calendar due date. Document dates are dates, not timestamps                                                                        |
| `due_time`                                       | Optional local time. Null means “date only”                                                                                        |
| `timezone`                                       | IANA zone used to interpret due date and notice times. Default from the family                                                     |
| `source_type`                                    | Nullable. `document` now; later `insurance_policy`, `asset`, `liability`                                                           |
| `source_id`                                      | Nullable. Required when `source_type` is set                                                                                       |
| `source_event`                                   | Nullable. For documents: `expiry` or `renewal`                                                                                     |
| `privacy`                                        | `private`, `shared`, `family`, `admin_only`                                                                                        |
| `managed_by_member_id`                           | Steward / responsible manager                                                                                                      |
| `assigned_to_member_id`                          | Optional responsible person. Assignment is not a privacy grant                                                                     |
| `lifecycle`                                      | Stored: `open`, `completed`, `dismissed`, `cancelled`                                                                              |
| `completed_at` / `completed_by_user_id`          | Completion details                                                                                                                 |
| `dismissed_at` / `dismissed_by_user_id`          | Dismissal details                                                                                                                  |
| `cancelled_at` / `cancel_reason`                 | Cancellation details. Reason is a short code, not a title                                                                          |
| `recurrence_rule`                                | Nullable. Unused in the first document release except as a reserved column                                                         |
| `created_by_user_id`, `created_at`, `updated_at` | Provenance                                                                                                                         |

Add `unique (id, family_id)` and composite FKs to `family_members`.

Do **not** store a copied document title as the long-term source of truth. The UI should show the current document title only after RLS allows the caller to read that document. If the source cannot be read, show a generic unavailable state and no title.

Standalone reminders keep their own title because there is no source row.

Optional `amount` and `currency` can wait until a financial module needs them. Demo overview amounts come from sample policies and deposits, which Phase 5D must not implement.

### Supporting tables

**`public.reminder_owners`**

Same pattern as `document_owners`: `(reminder_id, family_id, member_id)`, `ended_at`, never deleted. Needed so a reminder is a real record and owner-link confirmation can apply later.

**`public.reminder_notice_offsets`**

Per reminder, or inherited from a family default schedule:

- `offset_days` integer, `>= 0`
- unique `(reminder_id, offset_days)`
- default family schedule: 30, 15, 7, 3, 1, 0

Zero means on the due date. Custom schedules are extra rows, not hardcoded constants in a worker.

**`public.family_reminder_settings`**

One row per family:

- `timezone` IANA, default `Asia/Kolkata`
- default notice offsets
- `due_soon_days` default 7

This is additive. Do not rewrite `families` in a destructive way. A nullable `families.timezone` is also acceptable if kept in the same additive migration; a settings table is cleaner because reminder policy can grow without touching workspace identity.

**`public.notifications`**

In-app delivery records, not a second reminder:

| Column                                             | Purpose                                       |
| -------------------------------------------------- | --------------------------------------------- |
| `id`, `family_id`                                  | Tenancy                                       |
| `reminder_id`                                      | Source reminder                               |
| `recipient_user_id`                                | Login that may receive it                     |
| `recipient_member_id`                              | Person in that family                         |
| `channel`                                          | `in_app` in Phase 5D                          |
| `offset_days`                                      | Which notice this is                          |
| `occurrence_on`                                    | Due date this notice belongs to               |
| `status`                                           | `pending`, `delivered`, `failed`, `cancelled` |
| `deliver_after`                                    | timestamptz                                   |
| `delivered_at`, `attempt_count`, `last_error_code` | Retry state. Error code only, no payload      |
| `read_at`                                          | In-app read marker                            |

Unique idempotency key:

`(reminder_id, recipient_user_id, channel, offset_days, occurrence_on)`

Notification rows must not store document titles, categories, amounts, or file names. The in-app list can join to `reminders` under RLS after the user opens Pokkisham with AAL2.

### What not to duplicate

| Source field                          | Reminder treatment                                                         |
| ------------------------------------- | -------------------------------------------------------------------------- |
| `documents.title`                     | Read through document RLS when displaying                                  |
| `documents.privacy`                   | Copied onto generated reminders at sync time, then kept in lockstep        |
| `documents.expires_on` / `renewal_on` | Copied into `due_on` because a reminder needs its own due date and history |
| Version dates                         | Ignored                                                                    |
| Document description, tags, files     | Never copied                                                               |

Copying `due_on` is necessary. If the document date later changes, the old reminder occurrence is closed and a new open occurrence is created. History stays.

### Indexes and constraints

- `(family_id, due_on)` for calendar and dashboard windows
- `(family_id, lifecycle, due_on)` for open lists
- `(source_type, source_id, source_event)` where lifecycle is `open`, unique, so one document cannot have two open expiry reminders
- check: `source_type` and `source_id` are both null or both set
- check: `due_time` requires `timezone`
- check: completed / dismissed / cancelled timestamps match lifecycle
- composite FK `(assigned_to_member_id, family_id)`
- trigger: assigned member must belong to the same family
- trigger: a generated document reminder cannot be more visible than its source document

---

## 3. Reminder lifecycle design

### Stored versus calculated

Store only durable human or system outcomes:

| Stored `lifecycle` | Meaning                                                       |
| ------------------ | ------------------------------------------------------------- |
| `open`             | Still actionable                                              |
| `completed`        | A member confirmed the obligation                             |
| `dismissed`        | A member hid it without confirming the obligation             |
| `cancelled`        | Source date cleared, source archived, or steward cancelled it |

Calculate display status from `lifecycle`, `due_on`, family timezone, and `due_soon_days`:

| Display status                    | Rule                                                         |
| --------------------------------- | ------------------------------------------------------------ |
| Upcoming                          | `open` and due date is after the due-soon window             |
| Due soon                          | `open` and due date is within `due_soon_days`, but not today |
| Due today                         | `open` and due date is today in the reminder timezone        |
| Overdue                           | `open` and due date is before today                          |
| Completed / Dismissed / Cancelled | Stored lifecycle                                             |

Do not persist “overdue”. Midnight would otherwise require a writer, and a missed job would leave stale labels.

`due_soon` is new relative to the current helper. Keep the existing rule that a passed date never auto-completes.

### Actions

| Action            | Who                                                   | Effect                                                                                                            |
| ----------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Create standalone | Member with `create`                                  | New open reminder they manage                                                                                     |
| Edit              | Editor of that reminder                               | Title, notes, due date, assignment, notice offsets                                                                |
| Reschedule        | Editor                                                | Change `due_on`. Pending notices for the old occurrence are cancelled. New offsets are scheduled for the new date |
| Complete          | Anyone who can edit, or the assignee if they can view | `completed`. Pending notices cancelled                                                                            |
| Reopen            | Steward                                               | `completed` or `dismissed` returns to `open`. Does not rewrite history; audit records the reopen                  |
| Dismiss           | Anyone who can view                                   | Hides it for action lists. Does not complete the underlying obligation                                            |
| Cancel            | Steward, or system sync                               | Used when a source date is removed                                                                                |

Dismissal is personal-family workflow, not a privacy control. A dismissed private reminder stays invisible to people who could not already see it.

### Recurrence

Phase 5D should store an optional `recurrence_rule` and **not** generate recurring premium or SIP instances yet. Document expiry and renewal are one-shot dates. Recurrence belongs with insurance and investment modules.

When recurrence arrives, each occurrence gets its own `occurrence_on` and its own reminder or occurrence row. Completing March must not complete April.

### Source-document date changes

Handled in section 6. Summary:

- date set: create open reminder if none exists
- date changed: cancel or complete the old open occurrence according to the chosen rule, then create a new open reminder for the new date
- date cleared: cancel the open generated reminder
- file renewal / new version: leave reminder history alone

### Deleted, archived, or inaccessible sources

Documents are never deleted. If a document is archived:

- open generated reminders become `cancelled` with reason `source_archived`
- historical completed reminders remain for people who can still see the archived document, which today is the steward
- other members lose both the document and the reminder on the next query

If a grant is revoked, the next reminder query hides the generated reminder. Pending notifications for that recipient are cancelled. Already delivered in-app rows become unreadable through RLS.

### Duplicate prevention

- unique open generated reminder per `(document, expiry)` and `(document, renewal)`
- unique notification idempotency key
- sync function is transactional with `set_document_metadata`
- retries of the worker insert with `ON CONFLICT DO NOTHING`

---

## 4. Scheduling and notification architecture

### First-release channel

Phase 5D should deliver **in-app notifications only**.

The product asked not to assume email, SMS, or push. In-app rows need no paid provider, no device tokens, and no lock-screen payload. They also keep private titles inside an AAL2 session.

### Configurable schedule

Default offsets: 30, 15, 7, 3, 1, and 0 days before `due_on`.

Family settings provide the default. A reminder may override with its own offset rows. The worker reads offsets from the database. Application code must not hardcode the six values as the only allowed schedule.

Date-only document reminders should fire at a family-local morning hour, recommended `09:00` in the family timezone. That hour is a setting, not a code constant.

### Recommended scheduler

Use a daily, and later hourly, database job. Do not start with an always-on paid worker.

Preferred sequence, after approval:

1. Enable `pg_cron` on the **development** project only
2. Schedule one job that calls a `security definer` function such as `private.materialize_due_notifications()`
3. Keep the function in SQL so the job does not need `pg_net` or a secret key in `net.http_request_queue`

Supabase’s documented pattern of Cron + `pg_net` + secret key is unnecessary for in-app rows and is a worse secret-handling path. Official docs note that `pg_net` can write the decrypted key into a request queue until send.

If a later channel needs an Edge Function, that function should be invoked only after Vault storage is approved, and it still must not receive a blanket right to read private titles for delivery.

### Worker behaviour

The materialiser:

1. Computes “today” per family timezone
2. Finds open reminders whose notice date is today or earlier and not yet recorded
3. Resolves current recipients from **current** authorization, not from a snapshot taken when the reminder was created
4. Inserts in-app notification rows idempotently
5. Marks missed earlier offsets as skipped or delivered-late according to an approved catch-up rule
6. Writes identifier-only job audit or a private job log with counts, not titles

Catch-up recommendation: if the job was paused, create only the latest missed in-app notice per reminder and recipient, plus the due-date notice if still relevant. Do not emit six historical banners at once.

### Idempotency, retries, missed runs

| Concern               | Design                                                                       |
| --------------------- | ---------------------------------------------------------------------------- |
| Duplicate job run     | Unique notification key                                                      |
| Retry                 | Same insert is a no-op                                                       |
| Missed day            | Catch-up rule above                                                          |
| Timezone change       | Recompute `deliver_after` for pending rows. Delivered rows stay historical   |
| Recipient lost access | Cancel pending rows. RLS hides delivered rows                                |
| Free-plan pause       | Jobs do not run while the project is paused. Catch-up on next successful run |

`pg_cron` schedules in UTC. The SQL function must convert to each family’s timezone. Do not schedule “09:00 UTC” and treat that as India morning.

### What the worker may and may not do

Permission to process a reminder is not permission to view it.

The job may:

- read reminder due dates and ids
- evaluate current membership and record visibility through private helpers
- insert notification rows with ids only

The job may not:

- mark a premium paid or a document renewed
- send a title to a recipient who cannot view the reminder
- expose a service-role or secret key to apps
- bypass RLS for interactive clients

Interactive reads still use the user’s JWT and RLS.

---

## 5. Privacy and authorization design

Preserve the existing rule: **Family administrators do not automatically gain access to other members’ private financial records.** There is no reminder backdoor.

### Reminder visibility

Treat reminders as records.

| Privacy      | Who can view                                                                             |
| ------------ | ---------------------------------------------------------------------------------------- |
| `private`    | Owners and manager. Not admins                                                           |
| `shared`     | Those people, plus active grants                                                         |
| `family`     | Those people, plus members with `view`                                                   |
| `admin_only` | Those people, plus members with `view` and `manage_family`, because the steward chose it |

Generated document reminders inherit the document’s privacy, manager, and owners. A steward changing document privacy must update open generated reminders in the same transaction.

Standalone reminders default to `private`.

### Assigned-user permissions

Assignment does not grant access.

If the assignee cannot view the reminder under the rules above, the assignment RPC refuses. Do not create a second “assignee can always see it” path. That path would leak private document titles to a person who cannot open the document.

If product later wants a task visible without the source, that must be a separate standalone reminder with no source title, and it needs explicit approval.

### Explicit grants

Reuse `record_access_grants` with `record_type = 'reminder'`, after `record_access_state`, `record_manager_id`, and `record_owner_ids` gain reminder branches. Grants still require shared privacy, steward rights, AAL2, and active membership.

A document grant does not automatically insert a reminder grant. Visibility of a generated reminder should follow current document visibility through a helper such as `private.can_view_reminder`, which:

1. requires a protected session and active membership
2. if the reminder is source-linked to a document, requires `can_view_document`
3. otherwise applies reminder privacy rules

This keeps document revoke immediately effective even if a reminder grant row were stale.

### Removed members and cross-family isolation

- every check starts from an active membership
- removal hides reminders on the next query
- generated reminder grants, if any, are revoked with membership removal
- composite FKs prevent Family A reminders pointing at Family B people or documents
- other-family ids return empty or “Not allowed”, never a title

### Search and dashboard aggregation

Reminder lists, counts, calendar dots, and overview cards are ordinary RLS reads. Totals must never include hidden reminders. `security_invoker` views only, if views are added.

The current overview card uses sample data. When it switches to live reminders, it must use the same filtered snapshot rule as `FamilySnapshot`: never assemble records the viewer cannot see.

### Notification content

Recommended default, including in-app banners:

> You have a reminder due. Open Pokkisham to view details.

After the user is signed in and AAL2-verified, the reminder screen may show the title if RLS allows it.

Do not put document title, category, medical/identity type, amount, or owner name into:

- notification rows
- push payloads, later
- email or SMS, later
- worker logs
- audit metadata

Even in-app, the unread badge can stay generic. Details belong on the authorized reminder page.

### MFA

Reminder tables get the same restrictive protected-session policy as documents. RPCs call `require_protected_session()`. A password-only session sees no reminder rows and cannot complete or dismiss.

---

## 6. Document integration design

### Generation

When `set_document_metadata` saves dates:

| Document field   | Reminder                                                                    |
| ---------------- | --------------------------------------------------------------------------- |
| `expires_on` set | One open reminder, `kind = document_expiry`, `source_event = expiry`        |
| `renewal_on` set | A second open reminder, `kind = document_renewal`, `source_event = renewal` |
| both set         | Two distinct reminders                                                      |
| either cleared   | Cancel the matching open generated reminder                                 |

Also sync on `create_document` if dates can be supplied later, and on archive.

Do not generate reminders from `document_versions.effective_to`.

### Date updates

Recommended rule, needing approval:

1. Keep the previous reminder row as history
2. If the old reminder is still `open`, set it to `cancelled` with reason `source_date_changed`
3. Insert a new open reminder for the new date
4. Cancel pending notifications for the old reminder
5. Do not delete the old row

This preserves history and avoids silently rewriting a completed reminder’s due date.

If the old reminder was already `completed`, leave it completed and create a new open reminder for the new date. Completing last year’s passport reminder must not block next year’s date.

### File renewal versus date renewal

Uploading a new document version is not reminder completion.

A member must either:

- complete the reminder, and optionally edit `renewal_on` / `expires_on`, or
- edit the document dates, which reschedules the generated reminders

The worker never marks a document renewed.

### Privacy

A private document produces a private reminder. Sharing the document makes the generated reminder follow the new document visibility on the next read. The sync function updates stored reminder privacy so standalone reminder RLS and document-linked checks stay aligned.

Users who cannot view the document cannot view its reminders, search them, or count them.

### Existing documents

Phase 5D.2 should include a one-time backfill for current non-archived documents that already have `expires_on` or `renewal_on`. Backfill uses the same sync function and creates no duplicates if rerun.

---

## 7. Web and Android UI plan

Keep the first release small and consistent.

### Navigation

Unlock Calendar on web and Android when reminder screens exist. Leave Investments, Insurance, and Reports locked.

Documents dashboard 30-day windows can remain. They are document lists. Calendar becomes the reminder home.

### Screens

| Screen                    | First release                                                                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Overview card             | Replace sample reminders with live authorized open reminders, overdue and next 45 days. Keep the confirm-to-complete footer |
| Calendar / reminders home | Upcoming, due soon, overdue. Simple list first                                                                              |
| Month calendar            | Optional in 5D. A list plus filters is enough for the first release                                                         |
| Reminder detail           | Title, kind, due date, status, privacy, owner/manager, assignee, source link if readable                                    |
| Create / edit             | Standalone reminders only in the first UI. Document reminders are generated                                                 |
| Actions                   | Complete, dismiss, reschedule. Reopen for stewards                                                                          |
| Filters                   | Kind, status, owner, date window                                                                                            |
| Notifications             | In-app list with generic text until opened                                                                                  |

Privacy badge on every row. Hidden records never appear as redacted titles.

### Shared behaviour

Reuse current vault patterns:

- AAL2 gate before the module opens
- generic “Not allowed” / unavailable copy
- pull-to-refresh or reload after mutation
- Zod validation shared by web and Android
- no Storage paths, tokens, or secrets in reminder UI

Android iOS parity cannot be claimed until Xcode is available. Implement shared TypeScript helpers so iOS can reuse them later.

### Out of first UI

- drag-and-drop calendar
- email/SMS/push settings
- insurance premium workflows
- automatic completion

---

## 8. Testing and security plan

### Local database tests

- RLS: private reminder hidden from admin, ungranted member, and other family
- generated reminder follows document privacy, grant, revoke, archive, and removal
- Family Admin has no private reminder override
- AAL1 sees no reminder rows and cannot write
- assignment to a member who cannot view is refused
- loginless person can own a reminder and cannot receive a grant
- unique open generated reminder per document event
- date change keeps history and creates one new open row
- version upload does not complete or delete reminders
- notification unique key prevents duplicates
- audit rows contain ids and codes only

Extend catalogue tests: RLS on, no `anon` grants, protected-session policy, reminder branches in `record_manager_id` / `record_owner_ids` / `record_access_state`.

### Application tests

- shared status helper: upcoming, due soon, due today, overdue, completed, dismissed, cancelled
- timezone: `Asia/Kolkata` today around UTC midnight
- overview counts use visible reminders only
- web and Android hide complete/dismiss when unauthorized

### Hosted development tests

After migrations are pushed to development:

- schema fingerprint
- reminder authorization matrix with synthetic users
- document metadata change creates and reschedules reminders
- MFA required

Do not run hosted tests against production. Production does not exist as an approved target.

### Security review points

- worker cannot be called by `authenticated` to dump titles
- `materialize_due_notifications` is not executable by clients
- no secret key in app source
- logs contain counts and ids
- rate-limit reminder creation per family if abuse appears; not required for the first family-scale release
- notification list RPC or RLS read returns generic fields until the reminder detail query

---

## 9. Cost and infrastructure implications

| Item                       | Cost / constraint                                                                         | Recommendation                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| New tables and RPCs        | Free, inside current Supabase database                                                    | Use additive migrations                                                                        |
| In-app notifications       | Free                                                                                      | First channel                                                                                  |
| `pg_cron`                  | Documented as available on Supabase, including free. **Not enabled on development today** | Enable only after approval, development only                                                   |
| `pg_net` + secret key HTTP | Free, but weaker secret handling                                                          | Avoid for Phase 5D                                                                             |
| Edge Function schedule     | Free tier includes invocations, with free wall-clock limits                               | Not needed for in-app rows                                                                     |
| Email                      | Built-in mailer is rate-limited. Custom SMTP needs approval                               | Defer                                                                                          |
| Android/iOS push           | Expo/FCM/APNs setup, device tokens, privacy review                                        | Defer                                                                                          |
| SMS / WhatsApp             | Paid or approval-only                                                                     | Do not introduce                                                                               |
| Vercel cron                | Extra moving part                                                                         | Not required if `pg_cron` is approved                                                          |
| Free project pause         | Jobs stop while paused                                                                    | Catch-up on resume. Development already needs periodic use                                     |
| Backup                     | New tables ride along in existing logical dumps later                                     | Do not change backup architecture in 5D. Note Cron enablement as a setting restore must repeat |

No paid plan, SMS provider, or push vendor is required for the recommended first release.

---

## 10. Implementation phases and dependencies

Do not start these until this assessment is approved.

### Phase 5D.1 — Database and secure reminder foundation

Additive migration:

- reminder tables, settings, notice offsets, notifications
- RLS, MFA policy, grants
- RPCs: create, update, complete, dismiss, reopen, cancel, reschedule
- register reminders with record helpers
- audit events
- local tests

Depends on: current identity, MFA, grant, and audit model. No UI yet.

### Phase 5D.2 — Document reminder integration

- sync from `expires_on` and `renewal_on`
- privacy lockstep with documents
- date-change history
- archive cancellation
- backfill existing synthetic documents
- tests that version upload does not touch reminders

Depends on 5D.1. Changes `set_document_metadata` behaviour in a new migration, without editing deployed migration files.

### Phase 5D.3 — Web reminder experience

- unlock Calendar
- list, detail, create standalone, complete, dismiss, reschedule
- live overview reminder card from authorized rows
- filters and empty states

Depends on 5D.1 and 5D.2 so document reminders exist to display.

### Phase 5D.4 — Android reminder experience

Same flows as web. Android emulator QA. Do not claim iOS passed while Xcode/`simctl` remain unavailable.

Depends on 5D.3 for shared copy and status rules. Can overlap late 5D.3 if the RPCs are stable.

### Phase 5D.5 — Scheduling and in-app notifications

- family schedule and offsets UI, or settings defaults
- enable `pg_cron` on development after approval
- materialiser job, idempotency, catch-up, generic notification text
- in-app notification list

Depends on 5D.1. UI can land after 5D.3/5D.4. Do not enable Cron before the materialiser and RLS tests exist.

### Phase 5D.6 — Final security and cross-platform QA

Synthetic web and Android QA, authorization matrix, hosted tests, `npm run check`. Document iOS as unverified if still blocked.

Depends on 5D.1 through 5D.5.

This sequence is better than building UI before document sync, and better than enabling Cron before RLS exists.

---

## 11. Risks, unresolved questions and trade-offs

| Risk                                             | Why it matters                                      | Mitigation                                                                         |
| ------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Title leakage through reminders or notifications | Breaks private-document rule                        | Inherit source visibility. Generic notification text                               |
| Assignee backdoor                                | Assignment could bypass privacy                     | Assignment requires existing view rights                                           |
| Worker with service role                         | Could read every private title                      | SQL job writes ids only. Clients still use RLS                                     |
| Enabling Cron / `pg_net`                         | Hosted config and secret-queue risk                 | Approve Cron separately. Prefer SQL-only job                                       |
| Overview still mixed with sample finance         | Users may confuse demo premiums with live reminders | Switch only the reminder card, keep sample finance labelled until later milestones |
| Free project pause                               | Missed notices                                      | Catch-up rule                                                                      |
| Timezone mistakes                                | Due today flips a day early                         | Family timezone, default `Asia/Kolkata`                                            |
| Date-change history vs in-place edit             | In-place edit is simpler but loses history          | Prefer cancel-and-create                                                           |
| Completing reminder vs updating document dates   | Users may think complete renews the document        | Copy must say complete does not change the document                                |
| iOS unverified                                   | Mobile QA incomplete                                | Android first. Record iOS as a condition                                           |
| Backup not approved                              | Real data still blocked                             | Keep the gate                                                                      |
| Milestone numbering drift                        | README vs `APP_MODULES`                             | Align labels when Calendar is unlocked                                             |
| Recurrence too early                             | Premium schedules need insurance tables             | Reserve the column. Do not generate recurrences in 5D                              |

Unresolved questions are listed as approval items below.

Trade-off: generated reminders could be purely virtual queries over document dates, with no reminder rows. That is simpler, but it cannot support standalone obligations, completion history, dismissal, assignment, or later insurance due dates. Independent rows are the right foundation.

Trade-off: storing reminder privacy duplicates document privacy. The alternative is to compute visibility only from the source. Store the copy for RLS simplicity, and keep it in lockstep in the same transaction as document privacy changes.

---

## 12. Decisions requiring user approval

1. **Approve independent reminder records** with optional source links, rather than virtual document-only reminders.
2. **Approve default family timezone `Asia/Kolkata`**, with a later per-family timezone setting.
3. **Approve stored lifecycle** `open` / `completed` / `dismissed` / `cancelled`, and calculated `upcoming` / `due soon` / `due today` / `overdue`.
4. **Approve due-soon window of 7 days** as the default.
5. **Approve default notice offsets** 30, 15, 7, 3, 1, and 0, configurable per family and reminder.
6. **Approve date-change behaviour:** keep the old reminder as cancelled history and create a new open reminder.
7. **Approve that completing a reminder does not change document dates or versions.**
8. **Approve assignment only when the assignee can already view the reminder.**
9. **Approve generic notification text** until the authorized in-app detail screen is opened.
10. **Approve in-app notifications only for Phase 5D.** Email, push, SMS, and WhatsApp stay deferred.
11. **Approve enabling `pg_cron` on the development project** in Phase 5D.5. It is not enabled today.
12. **Approve SQL-only scheduling** rather than Cron + `pg_net` + secret key, for the first release.
13. **Approve unlocking Calendar** on web and Android when the reminder UI ships.
14. **Approve replacing sample overview reminders** with live authorized reminders, while sample financial figures remain labelled demo data.
15. **Approve the 5D.1–5D.6 implementation sequence.**
16. **Confirm backup/restore remains unapproved**, so Phase 5D stays synthetic-data and development-only.

---

## Recommended next milestone

If the decisions above are accepted, start **Phase 5D.1 — Database and secure reminder foundation**. Do not enable Cron, unlock Calendar, or change document metadata behaviour until 5D.1 RLS tests pass.

Stop after this assessment. No implementation was started.
