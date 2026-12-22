# Database conventions and authorization tests

See [`docs/database-schema/conceptual-schema.md`](../../docs/database-schema/conceptual-schema.md)
for the entity model and
[`docs/architecture/identity-and-access.md`](../../docs/architecture/identity-and-access.md)
for the access rules.

## Conventions

- **Keys:** `uuid` primary keys (`gen_random_uuid()`), foreign keys with explicit
  `on delete` behaviour. History is never cascaded away (`on delete restrict`).
- **Money:** `numeric(20, 4)` amount + `char(3)` currency column. Never `float`/`real`/`money`.
- **Quantities:** `numeric(24, 8)` (mutual fund units, fractional shares, grams of gold).
- **Dates:** `date` for calendar facts (trade date, maturity), `timestamptz` for events.
- **Timestamps:** `created_at`, `updated_at` (trigger `private.touch_updated_at`).
- **Tenancy:** every family-owned table has `family_id uuid not null`, indexed, and
  `unique (id, family_id)` so children can use composite same-family foreign keys.
- **People references:** always `(member_id, family_id) → family_members (id, family_id)`.
- **Ownership:** legal owners live in a join table pointing at `family_members`, never at
  `auth.users`. `managed_by_member_id` records who maintains the row.
- **Soft delete:** financial records use `archived_at` instead of `DELETE`.
- **RLS:** enabled on every table in `public`, policies `to authenticated` only. Record
  tables call `private.can_view_record` / `can_edit_record` / `can_create_record`.
- **Privileges:** start from `revoke all … from anon, authenticated` (Supabase grants
  everything by default), then grant only what is needed. Prefer RPCs for writes.
- **Functions:** `security definer` functions always set `search_path = ''` and qualify
  every name. Helpers live in the `private` schema, which the Data API doesn't expose.
- **Views:** `with (security_invoker = true)`, always.
- **Audit:** sensitive changes write to `audit_logs` via `private.write_audit` inside the
  same transaction, with no names, emails or amounts.

## Tests

```bash
npm run test:db       # just the database suites
npm test              # everything
```

The tests start an embedded PostgreSQL ([PGlite](https://pglite.dev)), load
`tests/support/supabase-shim.sql`, then apply every migration in order. The shim
provides:

- the Supabase roles (`anon`, `authenticated`, `service_role`);
- `auth.users`;
- `auth.uid()` / `auth.jwt()`, which read `request.jwt.claims`;
- Supabase's default "grant everything" privileges on `public`.

`db.as(user, …)` runs queries in a transaction as the `authenticated` role with that
user's JWT claims, exactly like PostgREST does.

| File                                 | Covers                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `tests/catalog.test.ts`              | Structural rules for every table, function, view and policy             |
| `tests/workspace.test.ts`            | Profiles, families, invitations, roles, revocation, multi-family, audit |
| `tests/record-access.test.ts`        | Record privacy levels, ownership and aggregates via a reference table   |
| `tests/record-authorization.test.ts` | Grant, revoke, steward-only ownership, admin isolation and audit        |
| `tests/documents.test.ts`            | Document privacy, versions, and storage authorization                   |
| `tests/reminders.test.ts`            | Reminder privacy, lifecycle, document date history and MFA              |
| `tests/support/sample-records.sql`   | **Test-only** reference record table showing the required RLS wiring    |

When adding a record table in a later milestone, copy the wiring from
`sample-records.sql` and add tests to `record-access.test.ts` (or a sibling) for the new
table.

PGlite is real PostgreSQL compiled to WebAssembly. It is not a hosted Supabase database,
so the same rules are also verified against the hosted project (below).

## Hosted end-to-end tests (opt-in)

```bash
npm run test:hosted
```

These run only against the **development** target in `backend/supabase/targets.local.json`.
They need `npx supabase login` and the URL plus publishable key in `apps/web/.env.local`.
Before anything runs, the config checks that this URL is the development project. It
refuses a production URL, any other project, or a missing target. SQL setup is sent with
`--remote=<development ref>`, never to whatever the CLI is linked to. They never run as
part of `npm test`.

1. **Setup.** Confirmed synthetic users (`e2e-<run>-…@example.com`) are inserted into
   `auth.users` through the CLI's own login. No secret API key or database password is
   used.
2. **Tests.** Every check then goes through the real Auth API and PostgREST with the
   publishable key, exactly like the apps:
   - sign-in;
   - email confirmation required;
   - the password policy;
   - sign-out revoking the refresh token;
   - workspaces, invitations, roles and the escalation rules;
   - direct-write refusal;
   - cross-family isolation;
   - multiple families per login;
   - revocation and rejoining;
   - the audit log.
3. **Record privacy.** These checks run inside a transaction that is **always rolled
   back**. They load `tests/support/sample-records.sql`, then switch to each real test
   user exactly as PostgREST does.
4. **Document storage** (`hosted/documents.test.ts`). Runs only after the document
   migration is pushed and the two Edge Functions are deployed to development. It
   re-checks the development project ref before creating anything, uses synthetic files
   tagged with the run id, and calls the real Auth, PostgREST, Storage and Functions
   APIs with the publishable key. It checks that direct Storage API calls cannot bypass
   authorization, and that a revoked user cannot get a new signed URL. A URL issued
   before revocation stays usable until it expires (at most 60 seconds).
5. **Record authorization** (`hosted/authorization.test.ts`). Runs only after
   `20261220120000_record_authorization.sql` is pushed to development. It re-checks the
   development project ref, uses synthetic families and documents tagged with the run id,
   and exercises grant, revoke, editor self-grant refusal, Family Admin isolation, direct
   write refusal and ownership history through PostgREST.
6. **Cleanup.** The workspace suite deletes its users and families. The document and
   authorization suites delete their logins only: documents and stored files are kept,
   because there is no deletion endpoint. Every leftover family, title, file name, file
   body and object metadata carries that run's id. Audit rows remain because the log is
   append-only.

Use a development project only. Never point this at a project that holds real data.
Never use real family documents in these tests.
