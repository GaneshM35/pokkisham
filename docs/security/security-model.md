# Security model

> **Current status (Milestone 2): authentication and workspace authorization are
> implemented and tested, but the application is not ready for real financial data.**
> Before real data is entered, the remaining items under
> [_Required before real data_](#required-before-real-data) must be done: backups and a
> tested restore, MFA, and storage policies. The Milestone 2 migrations are applied to the
> hosted development project and verified there. The follow-up migration
> `20261219090000_owner_link_confirmation.sql` still has to be pushed and re-verified with
> `npm run test:hosted`. There are no financial
> records or documents yet; the dashboard still shows fictional sample data.

## What exists now

**Authentication (Supabase Auth)**

- Email and password, with email confirmation and password reset by email link. The
  password policy is at least 10 characters with letters and digits. In
  `backend/supabase/config.jsonc` it applies to the local stack; the hosted project must
  be configured in its dashboard.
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
  echoes values.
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

Last run, 19 Dec 2026, before the owner-link migration: all 19 checks passed, including a
schema fingerprint showing the hosted database matched the repository migrations exactly.
Until the new migration is pushed, the fingerprint and the owner-link check will fail.

## Threat model (summary)

| Threat                                         | Mitigation                                                        | Status                           |
| ---------------------------------------------- | ----------------------------------------------------------------- | -------------------------------- |
| User reads another family's data               | Active-membership checks in RLS; composite same-family FKs        | ✅ Tested                        |
| Admin reads a member's private records         | No admin override; admin and data permissions separate            | ✅ Tested                        |
| Removed member keeps access                    | Every check requires `status = 'active'`; checked on each query   | ✅ Tested                        |
| Member escalates their own role                | RPC-only writes; subset rule; no self-change                      | ✅ Tested                        |
| Admin re-points a person at another login      | `linked_user_id` permanent; invitation check                      | ✅ Tested                        |
| Manager links own login to a person's records  | Owner access withheld until the record manager confirms           | ✅ Tested                        |
| Script steals the session                      | `httpOnly` cookies; nonce-based CSP                               | ✅ Tested                        |
| Invitation hijack                              | Hashed, single-use, expiring, bound to confirmed email            | ✅ Tested                        |
| Tampered client sends forged IDs               | RLS `WITH CHECK`, RPC checks, composite FKs                       | ✅ Tested                        |
| Secret key exposure                            | Not used by apps; never `NEXT_PUBLIC_`/`EXPO_PUBLIC_`; test guard | ✅ Tested                        |
| Aggregates bypass RLS                          | `security_invoker` views only; catalogue test                     | ✅ Tested                        |
| Leaked document URL                            | Private buckets + short-lived signed URLs                         | Milestone 6                      |
| Sensitive data in logs                         | No values in audit entries; safe error mapping                    | Partial; review before real data |
| Account takeover                               | Strong passwords, confirmation; MFA planned                       | MFA pending                      |
| Data loss (free tier has no automated backups) | Own scheduled backups + tested restore                            | **Pending**                      |

## Required before real data

1. ✅ RLS policies and isolation tests, passing in `npm test`.
2. ✅ Migrations applied to the hosted development project and verified there with
   `npm run test:hosted`. Re-run it for every new record table in Milestone 3+.
3. ✅ Hosted Auth: email confirmation on; minimum password length 10 with letters and digits
   (verified by `npm run test:hosted`). Set the Site URL and redirect URLs before inviting
   real users.
4. ☐ Storage policies and tests (Milestone 6), before any document upload.
5. ☐ A backup job and a restore rehearsed end to end, documented in `docs/security/`.
6. ☐ MFA available to all members (Supabase Auth supports TOTP).
7. ☐ A logging review confirming no sensitive values are written.
8. ✅ **Linking a login to an existing person needs the record manager's confirmation**
   (found in the Milestone 2 final review). A newly linked login gets no owner access
   until each record's manager confirms that specific login. Every Milestone 3+ record
   table must add its branch to `private.record_manager_id` and `private.record_owner_ids`
   (enforced by a catalogue test).
9. ☐ **Record tables (Milestone 3+): only a record’s owners or its manager may change
   its privacy level, owners or manager.** Otherwise someone with edit access to a shared or
   family-wide record could widen who sees it. Joint ownership shares must also total at
   most 100%.
10. ✅ **Web hardening:** `httpOnly` session cookies, the unused browser client removed, and
    a nonce-based Content-Security-Policy (checked in a production build: pages hydrate
    and sign-in works with no violations).
11. ☐ **Separate projects:** use a fresh Supabase project for real data, and never run
    `npm run test:hosted` against it. The current project is the development project and
    holds test audit entries.

Until all of these are done, treat this application as a prototype.
