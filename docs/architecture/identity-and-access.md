# Identity, family workspaces and access

Status: **implemented in Milestone 2.** Migrations:
[`backend/supabase/migrations/`](../../backend/supabase/migrations). Tests:
[`backend/database/tests/`](../../backend/database/tests).

This document records the decisions confirmed for Milestone 2 and how the system enforces
them.

## Confirmed decisions

1. **A Family Admin does not get access to other members' private records.** Managing a
   workspace and reading financial data are separate permissions. There is no admin
   override anywhere in the code, including after a member is removed.
2. **One login, many families.** A person has one Supabase Auth identity and one
   `user_profiles` row. Each family they belong to has its own `family_members` row (the
   person in that family) and its own `family_memberships` row (their access and role).
   Joining another family never creates a second account.
3. **Removing a member revokes access and nothing else.** Records, legal ownership,
   joint-ownership shares and history are untouched.
4. **Legal ownership is independent of logins.** Owners point at `family_members`. A
   person can own records without ever having a login, and getting a login later (or losing
   access) does not change what they own.

## Three separate concepts

```mermaid
erDiagram
  auth_users ||--|| user_profiles : "1:1"
  auth_users ||--o{ family_memberships : "access periods"
  families ||--o{ family_members : "people"
  families ||--o{ family_memberships : ""
  family_members ||--o{ family_memberships : "one active at a time"
  family_members |o--o| auth_users : "linked_user_id (permanent once set)"
  family_memberships }o--|| roles : ""
  roles ||--o{ role_permissions : ""
  role_permissions }o--|| permissions : ""
```

| Concept        | Table                          | Scope      | Lifecycle                                                  |
| -------------- | ------------------------------ | ---------- | ---------------------------------------------------------- |
| Login identity | `auth.users` + `user_profiles` | Global     | One per human. Never duplicated.                           |
| Person         | `family_members`               | One family | Kept forever; legal ownership points here.                 |
| Access + role  | `family_memberships`           | One family | `active` → `revoked`. Revoked rows are kept as history.    |
| Pending invite | `family_invitations`           | One family | Single use; expires; can be cancelled.                     |
| Explicit share | `record_access_grants`         | One family | Per record and person; revoked when the person is removed. |

### Identity binding

`family_members.linked_user_id` connects a person to a login. It can be set once (from
empty to a user) and never changed to a different user. A trigger enforces this even for
direct SQL. Consequences:

- A removed member who rejoins is reconnected to **the same person**, so their ownership
  and private records come back with them.
- Nobody, admins included, can point an existing person (and therefore their private
  records) at a different email address. An invitation that tries to do this is rejected.

### Linking a login to a person who had none

Someone with `manage_members` could invite an address they control and link it to a
person without a login, such as Lakshmi. So linking alone does not unlock her records:

- When `linked_user_id` is first set on an existing person, a trigger records
  `linked_at` and sets `owner_access_pending`. Neither column can be changed directly.
  People created by joining a family are never pending.
- While pending, the person gets **no owner access** to the records they legally own.
  Access through family-wide visibility, sharing grants or being a record's manager is
  unchanged.
- Each record's managing member confirms with `confirm_owner_access(record_type,
record_id, member_id)`. That writes a row to `owner_access_confirmations` and an audit
  entry. Only the manager can confirm, never the person themselves, and admins have no
  override. Confirmations survive leaving and rejoining.
- A confirmation is accepted only when the person has a linked login and is pending,
  is a legal owner of that record, and belongs to the record's family. It vouches for
  that specific login: it is deleted with the login and ignored if the person is ever
  linked to another one. Each confirmation is audited once.
- `private.record_manager_id` and `private.record_owner_ids` map a record to its manager
  and legal owners. Neither is callable by clients. They resolve documents, reminders and investment accounts; **every
  record table from Milestone 3 must add a branch to both**, and a catalogue test fails
  if one is missing.

## Permissions

| Permission       | Category       | Allows                                                     |
| ---------------- | -------------- | ---------------------------------------------------------- |
| `view`           | data           | See family-wide records and records explicitly shared      |
| `create`         | data           | Create records the member manages                          |
| `edit`           | data           | Edit records the member may change                         |
| `delete`         | data           | Delete or archive records the member owns or manages       |
| `export`         | data           | Export records the member can already see                  |
| `manage_members` | administration | Invite, add people without logins, change roles, revoke    |
| `manage_roles`   | administration | Create and edit custom roles                               |
| `manage_family`  | administration | Workspace settings; see records an owner marked admin-only |
| `view_audit_log` | administration | Read the workspace audit log                               |

System roles: **Family Admin** (all nine), **Member** (all data permissions),
**Viewer** (`view`). Families can add **custom roles** with any subset. For example, a
"membership manager" role with only `manage_members` can run invitations but sees no
financial records at all. A test covers exactly this case.

### Escalation rules

- You can only assign, revoke or edit a role whose permissions are a **subset of your
  own**.
- You can never change your own role or edit a custom role you hold.
- Every family keeps at least one Family Admin. The last admin can't leave or be demoted.
- Authorization failures return one generic "Not allowed" error, so other families' IDs
  can't be discovered by probing.

## Record privacy (applies to every record table from Milestone 3)

| Privacy      | Who can see it (all require an **active** membership in the family)                |
| ------------ | ---------------------------------------------------------------------------------- |
| `private`    | Legal owners and the managing member. **Not** admins.                              |
| `shared`     | The above, plus members with an active grant in `record_access_grants` (+ `view`)  |
| `family`     | The above, plus every member with `view`                                           |
| `admin_only` | The above, plus members with `view` **and** `manage_family`, by the owner's choice |

`admin_only` is the only way an admin sees someone else's record, and only because the
owner explicitly chose it. It is never a default.

Editing: owners and managers with `edit`; anyone with `edit` on `family` records;
grantees with an `edit`-level grant on `shared` records. Creating: members with `create`,
for records they manage.

These rules live in three Postgres functions,
`private.can_view_record`, `private.can_edit_record` and `private.can_create_record`.
Every record table's RLS policies must call them. A test-only table
([`sample-records.sql`](../../backend/database/tests/support/sample-records.sql)) shows the
required wiring and is used to test the rules before any financial module exists.

### Searches, exports, aggregates, APIs and storage

Clients query Postgres **as the signed-in user**, so RLS filters every path the same way:

- **APIs.** The web app and mobile app use the publishable key and the user's session.
  The secret key is not used to serve any request, and a test fails if client code
  mentions it.
- **Searches and exports** are ordinary queries, so they only see visible rows. Tests
  cover `ilike` search and row export.
- **Aggregates** (net worth, totals) must be computed either from rows the user fetched or
  in views declared `security_invoker = true`. A catalogue test fails if any view in
  `public` is not `security_invoker`. Tests show a sum over records excludes others'
  private amounts.
- **Storage.** Documents are records with the same privacy rules. The private `documents`
  bucket has no client policies at all; the `document-url` Edge Function asks the
  database, as the user, whether they may view that version, then signs a 60-second URL.
  Uploads are verified by `document-upload` before a version becomes available. Details in
  the [security model](../security/security-model.md#documents-and-storage).

## Invitations

1. A member with `manage_members` creates an invitation for an email address and a role
   (within their own permissions), optionally linked to an existing person.
2. The database returns a random token **once**. It has 244 bits of randomness, built
   from two v4 UUIDs. Only its SHA-256 hash is stored,
   and clients can't read even the hash column.
3. The inviter shares the link `/invite/<token>` privately. Email delivery is not
   automated yet; the free Supabase mailer is rate-limited and reserved for auth emails.
4. The invitee signs in or signs up with **that email address**, confirms it, and
   accepts. The invitation expires after 7 days by default (1–30 allowed) and can be used
   once.
5. A new invitation for the same email cancels the previous one, unless the previous one
   grants more than you hold. Likewise, you can only cancel invitations within your own
   permissions. Invitations to the same address in a family are serialised with a
   transaction lock, and a unique index allows only one pending invitation per address.

## Audit log

`audit_logs` is append-only. A trigger blocks `UPDATE` and `DELETE` even for the database
owner. Entries are written inside the RPCs and record: family, actor, action, target
type and ID, and non-sensitive metadata such as role IDs. Names, emails and amounts are
never stored. It can be read by members with `view_audit_log`, and each actor can see
their own entries.

Logged now: `family.created`, `family.updated`, `member.added`, `member.updated`,
`invitation.created`, `invitation.revoked`, `membership.joined`,
`membership.role_changed`, `membership.revoked`, `membership.left`, `role.created`,
`role.updated`, `owner_access.confirmed`, `document.created`, `document.updated`,
`document.privacy_changed`, `document.version_added`, `document.version_rejected`,
`document.current_version_changed`, `document.downloaded`, `document.archived`,
`document.owners_changed`, `document.manager_changed`, `record_access.granted`,
`record_access.revoked`. Grant and revoke metadata holds member ids and the access level
only.

Sensitive **reads** can't be captured by Postgres triggers. Record exports (Milestone 8)
and document views and downloads (Milestone 6) will each write an audit entry from the
server function that serves them.

## Write path

Clients have `SELECT` only, plus updating their own display name. Every other change is a
`security definer` RPC with `search_path = ''` that does four things:

1. Requires a signed-in user.
2. Checks permissions for the target family.
3. Enforces the invariants above.
4. Writes the audit entry in the same transaction.

| RPC                                            | Needs                                               |
| ---------------------------------------------- | --------------------------------------------------- |
| `create_family`                                | Signed in (max 20 active families)                  |
| `update_family`                                | `manage_family`                                     |
| `add_family_member`                            | `manage_members`                                    |
| `update_family_member`                         | `manage_members`, or the person themself            |
| `create_invitation` / `revoke_invitation`      | `manage_members` (+ subset rule)                    |
| `confirm_owner_access`                         | Manager of the record, not the person               |
| `get_invitation` / `accept_invitation`         | Signed in; token; matching confirmed email          |
| `change_member_role` / `revoke_membership`     | `manage_members` (+ subset rule, not self)          |
| `leave_family`                                 | Active member (not the last admin)                  |
| `create_custom_role` / `update_custom_role`    | `manage_roles` (+ subset rule)                      |
| `get_my_permissions`                           | Signed in (returns empty outside your families)     |
| `grant_record_access` / `revoke_record_access` | Record steward; record must be `shared` for a grant |
| `set_document_owners` / `set_document_manager` | Document steward                                    |

## Known limitations

- Record managers are not yet told when a person they manage records for gets a login,
  so pending confirmations are only visible on the Family page. Notifications are planned
  for Milestone 7.
- Invitation links contain the token in the URL path. The invitation page sets
  `Referrer-Policy: no-referrer`, and the tokens are single-use and expire.
- Grant and revoke are database RPCs. Documents and reminders have sharing screens. Investment sharing uses the same RPCs and awaits product screens.
- Managers and confirmed legal owners can read the grants on their own records.
  Grantees can still read only their own grants.
