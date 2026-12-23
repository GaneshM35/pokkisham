# Security model

See [the current roadmap](../development-roadmap.md) for web and Android vault, MFA, Calendar and notification evidence. iOS and operational recovery remain pending. Use synthetic data only.

## What exists now

**Authentication (Supabase Auth)**

- Email and password, with email confirmation and password reset by email link. The
  password policy is at least 10 characters with letters and digits. In
  `backend/supabase/config.jsonc` it applies to the local stack; the hosted project must
  be configured in its dashboard.
- **TOTP is mandatory** before family, invitation, document, grant or audit data.
  `private.require_user()` still means only that someone is signed in.
  `private.require_protected_session()` requires `aal2` and a verified TOTP factor that
  still exists. Password-only sessions may enroll, verify, sign out, manage a password
  under Auth’s own rules, and read or rename their own profile. A second authenticator
  is recommended. Lost-device recovery is operator-only; see
  [MFA recovery](../operations/mfa-recovery.md).
- **Web:**
  - Sessions live in `httpOnly`, `SameSite=Lax` cookies (`Secure` in production) via
    `@supabase/ssr`, and a request proxy (`apps/web/src/proxy.ts`) refreshes them. All
    auth runs on the server; there is no browser Supabase client, so page script cannot
    read the session.
  - Pages and Server Actions re-verify the user with the Auth server (`getUser()`).
  - The proxy is only an optimistic redirect.
- **Mobile:** sessions are stored in the iOS Keychain / Android Keystore (`expo-secure-store`,
  chunked), never in plain AsyncStorage.
- **No account enumeration:** sign-in, sign-up and reset show the same message whether or
  not an address exists.
- **Safe redirects:** only same-site relative paths are accepted after sign-in
  (`safeRedirectPath`, tested).

**Authorization (Postgres RLS)** — details in
[identity and access](../architecture/identity-and-access.md):

- RLS on every table in `public`. Policies apply only to the `authenticated` role; `anon`
  has no table or function access at all.
- Clients can only `SELECT`, apart from editing their own display name. All other writes
  are audited `security definer` RPCs with `search_path = ''`.
- **Family Admins have no access to other members' private records.** Administration
  permissions are separate from data permissions.
- Isolation between families: every check starts from an **active** membership in the
  target family. Same-family composite foreign keys stop cross-family references even
  through direct SQL.
- Revocation is immediate: the next query fails. History, people and legal ownership are
  kept. Sharing grants to the removed person are revoked so they don't silently return on
  rejoin.
- No privilege escalation: roles can only be granted within your own permissions, you
  can't change your own role, and the last Family Admin is protected.
- Invitations: single-use, expiring, bound to a confirmed email, with only the SHA-256
  hash stored and the hash column not readable by clients. You can only cancel an
  invitation whose role is within your own permissions.
- Linking a login to a person who had none (such as Lakshmi) does not give that login
  owner access to her records. Each record's manager must confirm it first
  (`confirm_owner_access`), and the person cannot confirm themselves. Access through
  family-wide visibility or sharing grants is unaffected.

**Secrets and logging**

- Only **public** Supabase values (URL, publishable key) are used by app code. The secret
  key isn't used anywhere, and a test fails if app or package source mentions it.
- `.env*` files are gitignored except `*.env.example`. Environment validation never
  echoes values. Tests also fail if an example env file contains a value, or if any
  `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` name looks like a secret.

**Environments** ([details](../operations/environments.md))

- Development and production are separate Supabase projects. The existing project is
  development until a production project is approved and created.
- Hosted database commands take an explicit `--target` and pass that project's ref to the
  CLI; the CLI's linked project is never used. Production pushes need the project ref
  typed in. Development and production configured to the same project is refused.
- Hosted tests (which create and delete users) refuse to run unless both the SQL target
  and the app URL are the development project.
- Every non-production build shows a "synthetic data only" banner. A missing or mistyped
  `*_APP_ENV` counts as development, so the warning fails safe.
- Database errors are mapped to safe messages: only messages raised deliberately reach
  the browser. Audit entries contain no names, emails or amounts.
- Content-Security-Policy with a per-request nonce and `strict-dynamic`
  (`apps/web/src/lib/csp.ts`): no inline or third-party scripts, `connect-src 'self'`,
  `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`.
- HTTP security headers: `X-Frame-Options: DENY`, `nosniff`, strict referrer policy,
  restrictive `Permissions-Policy`, HSTS, no `X-Powered-By`, `noindex`. Invitation pages
  send `no-referrer`.

## Tests

`npm test` runs these with every check:

| Suite                                                                                | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/database/tests/catalog.test.ts`                                             | RLS on every table; no `anon` grants; no client write grants except display name; token hash hidden; every policy scoped to `authenticated`; `search_path` pinned on definer functions; views are `security_invoker`; system roles seeded as documented; audit log append-only.                                                                                                                                                                                                                                                                          |
| `backend/database/tests/workspace.test.ts`                                           | Profiles private; anon denied; direct writes denied; cross-family isolation for families, people, memberships, invitations, audit and permissions; invitation hashing, preview, email binding, expiry, reuse and cancellation; escalation rules; last-admin protection; revocation; rejoin reconnects the same person; no re-linking to another login; multiple families per login; audit contents and visibility.                                                                                                                                       |
| `backend/database/tests/record-access.test.ts`                                       | Privacy levels through a reference record table: admins can't see private records; owners and managers can; viewers see family-wide and shared; admin-only roles see no data; other families see nothing; aggregates, search and export are filtered; create and edit rules; edit-level grants; cross-family owners rejected; removal keeps records, owners and joint shares; rejoin restores access; removal revokes grants; an owner without a login keeps ownership after getting one, but gets owner access only once the record's manager confirms. |
| `apps/web/src/lib/no-secrets.test.ts`                                                | No secret or service-role key reference in client or package code.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `packages/validation/src/workspace.test.ts`, `apps/web/src/lib/action-state.test.ts` | Input schemas, password policy, safe redirects, safe error messages.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

**How these tests run.** They run the real migrations in an embedded PostgreSQL (PGlite)
with a small Supabase shim. The shim provides the `anon`/`authenticated` roles,
`auth.users` and `auth.uid()`, and Supabase's permissive default grants. Queries run as
the real roles with JWT claims, so RLS is genuinely exercised.

The suite was checked against deliberately injected bugs (an admin override, ignoring
revocation, skipping the owner-link confirmation, and dropping the invitation-cancel
permission check) and caught each one. The shim doesn't reproduce everything in a hosted
Supabase database, so the same rules are also verified on the hosted project.

**Hosted verification** (`npm run test:hosted`, opt-in; see
[`backend/database/README.md`](../../backend/database/README.md)). Real Auth sessions
call PostgREST with the publishable key. The suite covers:

- sign-in;
- confirmation required;
- the password policy;
- sign-out;
- invitations;
- escalation rules;
- direct-write refusal;
- cross-family isolation;
- multiple families per login;
- revocation with the same still-valid access token;
- rejoining;
- linking a login to a person who had none;
- audit visibility.

The record-privacy scenario runs on the hosted database inside a rolled-back transaction.

Supabase's security advisor reports only expected items:

- our `security definer` RPCs, which are callable by signed-in users on purpose and
  check permissions inside;
- Supabase's own `public.rls_auto_enable()` event-trigger helper.

See the Phase 5D.6 report for later hosted evidence.

## Documents and storage

Migrations `20261220090000_document_storage.sql`,
`20261220100000_document_upload_completion.sql` and
`20261220110000_login_deletion_memberships.sql`, plus the `document-url` and
`document-upload` Edge Functions. Verified on the development project by
`npm run test:hosted` (35/35). Not deployed to production.

- **Documents are records.** Each one has a privacy level, a managing member and legal
  owners, checked by the same `can_view_record` / `can_edit_record` rules. A Family Admin
  gets nothing from being an admin; only `admin_only` (the owner's choice) shows them a
  document.
- **Version history.** Every upload is a new, numbered version: a renewal never overwrites
  the old policy. Finished versions, documents and owner rows can't be changed or deleted,
  even by the security-definer functions (triggers). A document points at its current
  version; switching it is audited. Archiving hides a document from everyone but its
  steward and keeps every file.
- **Stewards.** Only the manager, or a legal owner whose current login has been confirmed,
  can change privacy, archive, owners, the manager, or sharing. Editing (title, new
  versions) follows the usual edit rules. An edit grant does not let someone share the
  record, including with themselves.
- **Private bucket, no client storage access.** The `documents` bucket is private (20 MB;
  PDF, JPEG, PNG, HEIC). `storage.objects` has no policies, so apps can't list, read,
  write, overwrite or delete any object directly, and can't mint their own signed URLs.
- **Downloads** (`document-url`): the database authorizes the caller with their own session
  and writes `document.downloaded`; only then does the function sign a URL that expires
  after **60 seconds**. Removing access stops new links at once. A link already issued
  stays usable until it expires, for at most 60 seconds. That limit is inherent to signed
  URLs; revocation cannot recall a URL that was already handed out.
- **Uploads** (`document-upload`): the database reserves the version and a server-built path
  (`<family>/<document>/<version>`, no file names). The client uploads once with a
  non-overwriting token. The function reads the stored bytes and checks the real type
  (magic bytes, not the name or header), the exact declared size, and a SHA-256 checksum.
  The service-role-only `complete_document_version` then re-checks, as that user, that they
  still have edit access. Anything that fails is deleted and recorded as rejected.
- **Paths are never authorization.** Every decision starts from version IDs and RLS; a known
  path gives nothing.
- **Audit entries** carry IDs, version numbers, privacy levels and rejection reasons only —
  never titles, categories, file names, labels or contents.
- **Sharing grants** are created and revoked only by `grant_record_access` and
  `revoke_record_access`. Both require a steward, refuse a grant to the caller, and write
  an audit entry with member ids and the access level only. A trigger still requires the
  grant to point at a registered record in the same family. Revoking a grant hides the
  record on the next query. Managers and confirmed owners can read the grants on their
  records. Clients cannot insert, update or delete grant rows.
- **Ownership history.** Changing document owners ends the previous row (`ended_at`) and
  never deletes it. Ended owners lose steward powers. Existing versions are left unchanged.

Limits that remain:

- If a signed upload token is used after its version expired or was rejected, the file is
  stored but can never be downloaded. A cleanup job for such orphans is still to come.
- No per-family storage quota or rate limit yet; uploads are capped at three in progress
  per document.
- Admins with `view_audit_log` can see that a document was opened (IDs only). Phase 6
  reviews whether private-record events should be hidden from admins.
- Files are encrypted at rest by Supabase, not end-to-end.

## Threat model (summary)

| Threat                                         | Mitigation                                                           | Status                           |
| ---------------------------------------------- | -------------------------------------------------------------------- | -------------------------------- |
| User reads another family's data               | Active-membership checks in RLS; composite same-family FKs           | ✅ Tested                        |
| Admin reads a member's private records         | No admin override; admin and data permissions separate               | ✅ Tested                        |
| Removed member keeps access                    | Every check requires `status = 'active'`; checked on each query      | ✅ Tested                        |
| Member escalates their own role                | RPC-only writes; subset rule; no self-change                         | ✅ Tested                        |
| Admin re-points a person at another login      | `linked_user_id` permanent; invitation check                         | ✅ Tested                        |
| Manager links own login to a person's records  | Owner access withheld until the record manager confirms              | ✅ Tested                        |
| Script steals the session                      | `httpOnly` cookies; nonce-based CSP                                  | ✅ Tested                        |
| Invitation hijack                              | Hashed, single-use, expiring, bound to confirmed email               | ✅ Tested                        |
| Tampered client sends forged IDs               | RLS `WITH CHECK`, RPC checks, composite FKs                          | ✅ Tested                        |
| Secret key exposure                            | Not used by apps; never `NEXT_PUBLIC_`/`EXPO_PUBLIC_`; test guard    | ✅ Tested                        |
| Aggregates bypass RLS                          | `security_invoker` views only; catalogue test                        | ✅ Tested                        |
| Leaked document URL                            | Private bucket; 60-second URLs issued only after an RLS check        | ✅ Tested on development         |
| Disguised or oversized upload                  | Magic-byte type check, exact size, SHA-256, bucket limits            | ✅ Tested on development         |
| Document overwritten or deleted                | New version per upload; immutable versions; no client storage access | ✅ Tested on development         |
| Sensitive data in logs                         | No values in audit entries; safe error mapping                       | Partial; review before real data |
| Account takeover                               | Strong passwords, confirmation; mandatory TOTP                       | Verified on development          |
| Data loss (free tier has no automated backups) | Own scheduled backups + tested restore                               | **Pending**                      |

## Required before real data

1. ✅ RLS policies and isolation tests, passing in `npm test`.
2. ✅ Migrations applied to the hosted development project and verified there with
   `npm run test:hosted`. Re-run it for every new record table in Milestone 3+.
3. ✅ Hosted Auth: email confirmation on; minimum password length 10 with letters and digits
   (verified by `npm run test:hosted`). Set the Site URL and redirect URLs before inviting
   real users.
4. ✅ Document storage on the development project: private bucket, Edge Functions, and
   `npm run test:hosted` (Milestone 3, Phase 2). Production is not created.
5. ☐ A backup job and a restore rehearsed end to end, documented in `docs/security/`.
6. ✅ Mandatory MFA verified in development as recorded in Phase 5D.6.
7. ☐ A logging review confirming no sensitive values are written.
8. ✅ **Linking a login to an existing person needs the record manager's confirmation**
   (found in the Milestone 2 final review). A newly linked login gets no owner access
   until each record's manager confirms that specific login. Every Milestone 3+ record
   table must add its branch to `private.record_manager_id` and `private.record_owner_ids`
   (enforced by a catalogue test).
9. ☐ **Record tables (Milestone 3+): only a record’s owners or its manager may change
   its privacy level, owners, manager or sharing.** Documents follow this through steward-only
   RPCs, and grant/revoke is audited. Joint-ownership share totals are designed and deferred
   until the financial record tables exist. Each later record table must repeat the steward
   rule and register with the catalogue checks.
10. ✅ **Web hardening:** `httpOnly` session cookies, the unused browser client removed, and
    a nonce-based Content-Security-Policy (checked in a production build: pages hydrate
    and sign-in works with no violations).
11. ☐ **Separate projects:** use a fresh Supabase project for real data, and never run
    `npm run test:hosted` against it. The current project is the development project and
    holds test audit entries.

Until all of these are done, treat this application as a prototype.

## Existing exceptions

Only self-service profile display name has a direct column update grant. Notification read receipts use a protected RPC without a separate audit entry. Neither exception applies to investment writes.

### Phase 6A.10 sharing transactions

[Permission lifecycle and verification](../phase-6a-10-authorization-concurrency-remediation.md) applies to investments, documents and reminders. Grant, revoke and owner confirmation serialize on the registered parent before active membership and grant locks. Revalidate authority after waiting. Leaving shared privacy ends prior grants. Re-entering shared requires fresh grants. Archive and cancellation close grants. Generated reminders inherit document access. Membership loss ends sharing while preserving independent legal ownership history.
