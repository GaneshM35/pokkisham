# Conceptual schema (draft)

Status: **design only.** No tables exist yet. Milestone 2 implements the identity and
family tables with RLS; later milestones add the rest. Conventions are in
[`backend/database/README.md`](../../backend/database/README.md).

## Core idea: three different "people" on every record

| Concept        | Column(s)                         | Points to        |
| -------------- | --------------------------------- | ---------------- |
| Legal owner(s) | `record_owners(member_id, share)` | `family_members` |
| Manager        | `managed_by_member_id`            | `family_members` |
| Author         | `created_by_user_id`              | `auth.users`     |

`family_members` represents people in the family whether or not they can log in (children,
elderly parents). A login is linked through `family_memberships`. The authenticated user ID
is **never** used as the owner of an asset.

## Entity map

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

## Groups

**Identity and family:** `user_profiles` (1:1 with `auth.users`), `families`,
`family_members`, `family_memberships` (user ↔ family, role, status, revoked_at),
`family_invitations` (hashed token, expiry, invited role), `roles`, `permissions`,
`role_permissions`, `record_access_grants` (per-record sharing for the "shared" privacy
level).

**Financial:** `asset_categories`, `investment_accounts` (demat, folio, PPF account…),
`assets`, `asset_owners`, `asset_valuations` (dated), `transactions` (dated cash flows:
buy, sell, dividend, interest, contribution, fee), `income_records`, `liabilities`,
`liability_owners`.

**Insurance:** `insurance_policies`, `policy_members` (insured, nominee, with share),
`policy_premiums` (due and paid — paid only on confirmation), `insurance_claims`. Policies
are deliberately separate from `assets` so cover can never leak into net worth.

**Documents:** `documents` (metadata + private storage path, never a public URL),
`document_categories`, `document_tags`, `document_relationships`, `document_versions`.

**System:** `reminders`, `notifications`, `audit_logs` (append-only, no sensitive values),
`import_batches`, `import_files`.

## Privacy model

Every family-owned record has `privacy` ∈ `private | shared | family | admin_only`:

| Level        | Who can view                                                 |
| ------------ | ------------------------------------------------------------ |
| `private`    | Members who are legal owners or the manager of the record.   |
| `shared`     | The above, plus members listed in `record_access_grants`.    |
| `family`     | All active members of the family with the `view` permission. |
| `admin_only` | Family Admins (plus owners/manager).                         |

Role permissions (`view`, `create`, `edit`, `delete`, `export`, `manage_members`) further
limit what a member can do with records they can see. Revoking a membership removes access
immediately but never deletes records or history.

## Open questions for review

1. Should a Family Admin be able to see `private` records of other members? (Current draft:
   **no** — admins manage membership, not everyone's private data.)
2. Should `family_members` be shareable across workspaces when a person belongs to two
   families (e.g. parents' and own family)? Draft: separate member rows per family, linked
   to the same user.
