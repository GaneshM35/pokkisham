# Database schema

Status:

- **Identity and family tables: implemented** in Milestone 2, with RLS and tests.
- **Documents: implemented** in Milestone 3, including steward-only sharing.
- **Reminders: foundation, document sync, Calendar UI, in-app notifications and**
  Phase 5D QA implemented. iOS remains unverified.
- **Financial, insurance and remaining system tables: design only.** They arrive
  in later milestones. Share-percentage totals wait for those tables.
- **Phase 6 investment architecture is assessed and revised, not implemented.** See
  [`docs/phase-6-investment-architecture-assessment.md`](../phase-6-investment-architecture-assessment.md).

Conventions are in [`backend/database/README.md`](../../backend/database/README.md). Access
rules are in [identity and access](../architecture/identity-and-access.md).

## Core idea: three different "people" on every record

| Concept        | Column(s)                                   | Points to        |
| -------------- | ------------------------------------------- | ---------------- |
| Legal owner(s) | `<record>_owners(member_id, share_percent)` | `family_members` |
| Manager        | `managed_by_member_id`                      | `family_members` |
| Author         | `created_by_user_id`                        | `auth.users`     |

`family_members` holds the people in a family, whether or not they can log in (children,
elderly parents). A login is connected to a person through
`family_members.linked_user_id`, and access is granted through `family_memberships`. The
authenticated user ID is **never** used as the owner of an asset.

## Decisions (confirmed for Milestone 2)

| Question                                                 | Decision                                                                                                  |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Can a Family Admin see other members' `private` records? | **No.** Administration and data access are separate permissions. No admin override, enforced in RLS.      |
| A person in two families (parents' and their own)?       | **One login and one profile; a separate person and membership row per family**, each with its own role.   |
| What happens to records when a member is removed?        | **Nothing.** The membership becomes `revoked`; people, ownership, shares and history are kept.            |
| Can a legal owner have no login?                         | **Yes.** Ownership points at `family_members`; a login can be linked later and the person stays the same. |
| Can a person be re-linked to a different login?          | **No.** `linked_user_id` is permanent once set (trigger-enforced).                                        |

## Implemented tables (Milestone 2)

| Table                        | Key columns / constraints                                                                                                                                                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user_profiles`              | `id` = `auth.users.id`; `display_name`. Created by trigger on sign-up. Readable only by its owner.                                                                                                                                                                                                   |
| `families`                   | `name`, `base_currency` (INR/USD), `created_by_user_id`.                                                                                                                                                                                                                                             |
| `family_members`             | `family_id`, `display_name`, `relationship`, `linked_user_id` (nullable, permanent once set), `linked_at`, `owner_access_pending` (trigger-managed). `unique (id, family_id)`; `unique (family_id, linked_user_id)`.                                                                                 |
| `owner_access_confirmations` | `(record_type, record_id, member_id, linked_user_id)` primary key, `family_id`, `confirmed_by_user_id`. Vouches for one specific login and is deleted with it. Written only by `confirm_owner_access`; readable by the person and by the confirmer while still a member. Composite FK to the person. |
| `permissions`                | Fixed catalogue of 9 keys, each `data` or `administration`.                                                                                                                                                                                                                                          |
| `roles`                      | `kind` ∈ admin/member/viewer (system, `family_id` null) or custom (per family). `unique (family_id, lower(name))`.                                                                                                                                                                                   |
| `role_permissions`           | `(role_id, permission_key)`.                                                                                                                                                                                                                                                                         |
| `family_memberships`         | `family_id`, `user_id`, `member_id`, `role_id`, `status` active/revoked, `revoked_at/by`. One active membership per user per family and per person. Composite FK `(member_id, family_id)`.                                                                                                           |
| `family_invitations`         | `email` (normalised), `role_id`, optional `member_id`, `token_hash` (SHA-256, unique, not client-readable), `expires_at`, `accepted_*`, `revoked_*`. One pending per email per family.                                                                                                               |
| `record_access_grants`       | `record_type`, `record_id`, `grantee_member_id`, `access_level` view/edit, `revoked_*`. Composite FK keeps the grantee in the same family.                                                                                                                                                           |
| `audit_logs`                 | `family_id`, `actor_user_id`, `action`, `target_type`, `target_id`, small `metadata`. Append-only; no FKs so history survives account deletion.                                                                                                                                                      |

## Implemented tables (Milestone 3 · documents)

Migrations `20261220090000_document_storage.sql`,
`20261220100000_document_upload_completion.sql`,
`20261220110000_login_deletion_memberships.sql` and
`20261220120000_record_authorization.sql`. Document storage was verified on the
development project. The authorization migration is local until it is pushed there.

| Table               | Key columns / constraints                                                                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `documents`         | `family_id`, `title`, `category`, `privacy` (default `private`), `managed_by_member_id`, `current_version_id` (must be an available version of this document), `description`, `tags`, `expires_on`, `renewal_on`, `archived_at/by`. Never deleted. Document dates are independent of version `effective_from` / `effective_to`. |
| `document_owners`   | `id`, `(document_id, family_id, member_id)`, `ended_at`. Legal owners, separate from the manager. One active row per person. Removing an owner sets `ended_at` and keeps the row. Composite FKs keep owners in the document's family. Rows are never deleted. Documents have no share percentages.                              |
| `document_versions` | `version_number` (per document), `status` pending/available/rejected, server-built `object_path` (not client-readable), declared and verified `mime_type` / `size_bytes`, `sha256`, `original_filename`, `version_label`, `effective_from/to`, `make_current`, uploader. Immutable once finished.                               |

A renewal (for example, next year's insurance policy) is a new version with its own label
and effective dates; the previous version stays available as history. Linking documents
to a policy or asset (`document_relationships`) comes with those record tables.

## Implemented tables (Phase 5D.1 · reminders)

Migration `20261224100000_reminder_foundation.sql`. Document sync is
`20261224120000_document_reminder_integration.sql`. In-app notifications are
`20261224130000_in_app_notifications.sql`.

| Table                            | Key columns / constraints                                                                                                                                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `family_reminder_settings`       | One row per family. `timezone` default `Asia/Kolkata`, `due_soon_days` default 7, `notice_hour` default 9.                                                                                                        |
| `family_reminder_notice_offsets` | Configurable family default offsets. Seeded as 30, 15, 7, 3, 1 and 0.                                                                                                                                             |
| `reminders`                      | Independent records. Optional `source_document_id` with a same-family FK. Stored lifecycle `open` / `completed` / `dismissed` / `cancelled`. Date-only `due_on`. Assignment does not grant access. Never deleted. |
| `reminder_owners`                | Legal owners, ended rather than deleted.                                                                                                                                                                          |
| `reminder_notice_offsets`        | Per-reminder notice schedule copied from the family default unless overridden.                                                                                                                                    |
| `notifications`                  | In-app notice rows. Identifiers and schedule only. No titles or bodies. Recipient reads require AAL2 and current reminder visibility. Never deleted by clients.                                                   |

Generated document reminders store a generic label, not the document title. Date
changes cancel the previous open occurrence and insert a replacement with lineage.
The development scheduler calls `private.materialize_due_notifications()` through
SQL-only `pg_cron`. Production scheduling is not enabled.

### Integrity rules worth knowing

- **Same-family references.** Every reference from a family row to a person is a
  composite foreign key `(member_id, family_id) → family_members (id, family_id)`. A row
  in family A can't point at a person in family B, even through direct SQL.
- **Memberships match their person.** A trigger checks that `user_id` equals the person's
  `linked_user_id`, that the role belongs to the same family (or is a system role), and
  that a revoked membership is never reactivated. Rejoining creates a new row.
- **History is kept.** `on delete restrict` everywhere family history matters. Deleting an
  auth account cascades only to that user's profile and membership rows. People and
  ownership remain, with `linked_user_id` set to null.

## Planned record tables (Milestone 3+)

Every record table must:

1. Have `family_id uuid not null` and `unique (id, family_id)`.
2. Have `privacy` (`private | shared | family | admin_only`) and
   `managed_by_member_id` with a composite family FK.
3. Keep legal owners in `<record>_owners (record_id, family_id, member_id, share_percent)`
   with composite FKs to the record and to the person. Joint-ownership shares are a
   financial-record rule: each share is greater than 0 and at most 100, and the active
   shares of one record must total exactly 100. That constraint is deferred until the
   asset, liability and similar tables exist. Documents have owners without shares.
   Removing an owner ends the row (`ended_at`) and never deletes it.
4. Enable RLS with policies that call `private.can_view_record`, `can_edit_record` and
   `can_create_record`, passing the owner IDs from a `security definer` helper.
5. Expose aggregates only through `security_invoker` views.
6. Add a trigger so a `record_access_grants` row for this `record_type` can only
   reference a record in the same family.
7. Add a branch to both `private.record_manager_id` (the record's
   `managed_by_member_id`) and `private.record_owner_ids` (its current legal owners), so
   newly linked owners can be confirmed. A catalogue test fails if a record or owner table
   is missing from either.
8. Add a branch to `private.record_access_state` so `grant_record_access` and
   `revoke_record_access` can see the record's family, privacy and archive flag.
9. Share only through those two audited RPCs. A steward is the manager, or a confirmed
   legal owner. Editors, including people with an edit grant, cannot grant access, and
   nobody can grant access to themselves. Family Admin status is not enough.

The test fixture
[`sample-records.sql`](../../backend/database/tests/support/sample-records.sql) is the
reference implementation of items 1–8.

### Joint ownership (design now, share totals later)

Financial owner tables will store `share_percent`. The rules, once those tables exist:

- each active share is greater than 0 and at most 100;
- the active shares of one record total exactly 100, enforced by a deferred constraint
  trigger so a multi-row change can be applied in one transaction;
- ending an owner keeps the historical share on the ended row and requires the remaining
  active shares to total 100 again;
- tests must reject a missing share, a share of 0, a total other than 100, and a share
  that would let an editor rewrite ownership.

Those constraints are not applied yet. Document owners have no `share_percent`, and no
financial record tables exist in this phase.

## Historical entity map

The Phase 6 dictionary supersedes the generic investment assets and transactions below.

```mermaid
erDiagram
  user_profiles ||--o{ family_memberships : "has"
  families ||--o{ family_memberships : "grants access via"
  families ||--o{ family_members : "contains"
  family_memberships }o--|| family_members : "is linked to"
  family_memberships }o--|| roles : "has role"
  roles ||--o{ role_permissions : ""
  families ||--o{ family_invitations : ""
  families ||--o{ record_access_grants : ""

  families ||--o{ assets : ""
  assets ||--o{ asset_owners : ""
  asset_owners }o--|| family_members : ""
  assets ||--o{ asset_valuations : ""
  assets ||--o{ transactions : ""
  investment_accounts ||--o{ assets : "holds"
  families ||--o{ liabilities : ""

  families ||--o{ insurance_policies : ""
  insurance_policies ||--o{ policy_members : "insures / nominee"
  insurance_policies ||--o{ policy_premiums : ""
  insurance_policies ||--o{ insurance_claims : ""

  families ||--o{ documents : ""
  documents ||--o{ document_versions : ""
  documents ||--o{ document_relationships : "links to asset / policy"

  families ||--o{ reminders : ""
  families ||--o{ audit_logs : ""
  families ||--o{ import_batches : ""
  import_batches ||--o{ transactions : "created"
```

## Groups (planned)

- **Financial:**
  - `asset_categories`
  - `investment_accounts` (demat, folio, PPF account…)
  - `assets` and `asset_owners`
  - `asset_valuations` (dated)
  - `transactions`: dated cash flows such as buy, sell, dividend, interest, contribution
    and fee
  - `income_records`
  - `liabilities` and `liability_owners`
- **Insurance:**
  - `insurance_policies`
  - `policy_members` (insured, nominee, with share)
  - `policy_premiums` (due and paid; paid only on confirmation)
  - `insurance_claims`

  Policies are deliberately separate from `assets` so cover can never leak into net
  worth.

- **Documents:** `documents`, `document_owners` and `document_versions` are implemented
  (above). Tags are a document-level `text[]`. Still planned: `document_relationships`.
- **System:** `import_batches`, `import_files`.
