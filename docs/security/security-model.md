# Security model

> **Current status (Milestone 1): not secure for real data.** There is no authentication,
> no database and no storage. The app shows fictional sample data only. Do **not** enter
> or upload real personal or financial information until the items marked _Required
> before real data_ below are implemented and tested.

## What exists now

- Secrets are read from environment variables; `.env*` files are gitignored (only
  `.env.example` files are committed).
- Only **public** Supabase values (URL, publishable key) are referenced by client code.
  The secret key is not used anywhere yet.
- `server-only` guards the server Supabase client so it cannot be imported into a client
  bundle.
- Environment validation never echoes values — only which variable is missing or invalid.
- HTTP security headers on every web response: `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, strict referrer policy, restrictive
  `Permissions-Policy`, HSTS. `X-Powered-By` is disabled.
- The web app sends `noindex, nofollow`.
- Input schemas (zod) exist for money, dates, ownership and records; they will guard every
  write from Milestone 2.

## Threat model (summary)

| Threat                                         | Mitigation                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| User reads another family's data               | RLS on every table keyed on `family_id` + active membership. Cross-family tests.            |
| Member reads another member's private records  | Privacy level + owner/manager/grant checks in RLS. Tests per level.                         |
| Removed member keeps access                    | Policies require `status = 'active'` membership; sessions re-checked on each query.         |
| Leaked document URL                            | Private buckets only; short-lived signed URLs issued after an RLS-checked lookup.           |
| Secret key exposure                            | Never prefixed `NEXT_PUBLIC_`/`EXPO_PUBLIC_`; used only in trusted server jobs.             |
| Tampered client sends forged owner/family IDs  | Server-side validation + RLS `WITH CHECK` clauses; DB constraints.                          |
| Sensitive data in logs                         | No logging of amounts, IDs of documents, PAN/Aadhaar etc. Audit log stores action metadata. |
| Invitation hijack                              | Single-use, hashed, expiring tokens bound to the invited email.                             |
| Data loss (free tier has no automated backups) | Scheduled logical backups we control + documented, tested restore.                          |

## Planned controls by milestone

**Milestone 2 — authentication and family workspace**

- Supabase Auth (email + password, password reset). Session cookies via `@supabase/ssr`
  with a request proxy that refreshes sessions.
- Tables: profiles, families, members, memberships, invitations, roles, permissions.
- RLS enabled on every table; helper functions in a non-exposed schema.
- Automated tests: user A cannot read/write family B; viewer cannot write; revoked member
  loses access; member cannot escalate own role.
- Audit log entries for membership and role changes.

**Milestone 6 — document vault**

- Private Storage buckets with policies mirroring table RLS; object paths keyed by
  `family_id`; no public buckets; signed URLs with short expiry; file type and size limits.

## Required before real data

1. RLS policies and isolation tests (Milestone 2) passing in CI.
2. Storage policies and tests (Milestone 6) before any real document upload.
3. Backup job + a restore rehearsed end to end, documented in `docs/security/`.
4. MFA available for all members (Supabase Auth supports TOTP).
5. Review of logging to confirm no sensitive values are written.

Until all of these are done, this application must be treated as a prototype.
