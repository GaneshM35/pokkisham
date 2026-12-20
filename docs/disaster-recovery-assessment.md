# Disaster-recovery assessment

**Phase 4B Stage 1 inventory, updated with later recovery evidence.**

This document records what must be recovered, what Supabase itself backs up, and what cannot be reconstructed from the repository alone. The proposed design is in [backup architecture](backup-architecture.md).

A database dump is not a Pokkisham backup. A local synthetic restore rehearsal has been completed. Operational recovery approval remains pending. Pokkisham is not production-ready and is not operationally recoverable.

## Current evidence

The Phase 4C local rehearsal restored a development snapshot into an isolated local Supabase stack:

- 11 Auth users
- 1 MFA factor
- 19 families
- 47 members
- 12 documents
- 38 versions
- 10 migrations
- 18 Storage objects
- All 18 Storage checksums matched

Still unproven or pending:

- Original-password authentication remains unproven
- The 24-hour RPO remains unproven
- Production recovery remains untested
- No known-good two-copy operational backup exists
- Operational recovery approval remains pending

The Stage 1 inventory below remains the recovery checklist. Its original “not done yet” statements describe the project at Stage 1, not the current evidence.

## Scope and sources

Inspected locally:

- `backend/supabase/config.jsonc`, migrations, Edge Functions, target guards
- environment catalogues, `.gitignore`, security and operations docs
- existing scripts: none for backup or restore

Official sources, read on 20 December 2026:

- [Database Backups](https://supabase.com/docs/guides/platform/backups)
- [Pricing](https://supabase.com/pricing)
- [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [CLI `db dump`](https://supabase.com/docs/reference/cli/supabase-db-dump)
- [Automated backups using GitHub Actions](https://supabase.com/docs/guides/deployment/ci/backups)
- [Restore a Platform Project to Self-Hosted](https://supabase.com/docs/guides/self-hosting/restore-from-platform)
- [Restore to a new project](https://supabase.com/docs/guides/platform/clone-project)
- [Download objects](https://supabase.com/docs/guides/storage/management/download-objects)
- [Vault](https://supabase.com/docs/guides/database/vault)
- [PITR usage](https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery)
- [Storage size](https://supabase.com/docs/guides/platform/manage-your-usage/storage-size)

Not verified in this stage:

- The live plan of either hosted project
- Current database size, Storage size, or object count
- Dashboard Auth, SMTP, MFA, and URL settings
- Whether Docker, `psql`, `age`, or an off-site disk are available on the operator machine

Production project `ccvjxewrqtdzeafyslqu` was not accessed. Development project `twtznzcaqaihjwlwyhqn` was not accessed.

`docs/operations/environments.md` still says the production project has not been created. The current instruction is that the Singapore project exists and must stay untouched.

## Current recovery posture

| Item                               | Status                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| Application migrations             | In Git. Rebuild schema, RLS, functions, triggers, and the private `documents` bucket          |
| Edge Function source               | In Git. Must be redeployed after a restore                                                    |
| Hosted Auth dashboard settings     | Not in migrations. Must be reapplied by hand                                                  |
| Database data, including Auth rows | Stage 1: not backed up. Encrypted dumps now exist in design; no operational known-good backup |
| Storage file bytes                 | Stage 1: not backed up. Local rehearsal restored 18 objects with matching checksums           |
| Automated Supabase backups         | Not available on the Free plan                                                                |
| Tested restore                     | Local synthetic rehearsal completed. Operational restore not approved                         |
| Real family data                   | None stored                                                                                   |

The security model already lists “a backup job and a restore rehearsed end to end” as required before real data.

## Official Supabase backup capabilities

### Verified from official documentation

**Automatic database backups**

- Free Plan: automatic backups are not included.
- Pro Plan: daily backups, retained 7 days. Listed from $25/month.
- Team Plan: daily backups, retained 14 days.
- Enterprise: up to 30 days.
- Free-plan projects are told to export with `supabase db dump` and keep off-site copies.
- Production checklist: database backups are not available for download on the Free Plan.

**Point-in-time recovery**

- Not included on the Free Plan.
- Paid add-on on Pro, Team, and Enterprise.
- Worst-case RPO stated by Supabase: 2 minutes.
- Enabling PITR replaces daily backups.
- Price: about $100/month for 7 days, $200 for 14 days, $400 for 28 days. Not covered by the spend cap.

**What a database backup contains**

- Database backups do **not** include objects stored through the Storage API. The database stores only metadata about those objects.
- Restoring an old database backup does not restore Storage objects deleted after that backup.
- Daily backups do not store passwords for custom roles.
- A CLI data dump includes `auth.users` data. Supabase’s restore guide states that such a dump contains password hashes, MFA factor secrets, and active refresh tokens.

**Logical export**

- `supabase db dump` is the documented Free-plan export method.
- It runs `pg_dump` in a container and needs Docker.
- Default dump excludes Supabase-managed schemas such as `auth` and `storage`.
- Documented backup set: roles (`--role-only`), schema, and data (`--data-only --use-copy`), excluding `storage.buckets_vectors` and `storage.vector_indexes`.
- Migration history lives in `supabase_migrations` and must be dumped separately if it is to be preserved.
- Custom triggers and policies on `auth` and `storage` are not in the default schema dump. Pokkisham has trigger `on_auth_user_created` on `auth.users`.

**Restore limits**

- A new project does not work like the original until Storage objects, Edge Functions, Auth settings, API keys, extensions, and project settings are restored or reconfigured.
- Manual logical restore does not copy the project encryption root key. “Restore to a new project” does copy that key, and that feature is exclusive to paid plans with physical backups.
- Backup files never contain the root key.
- JWT secrets differ between projects. Access tokens from the old project are not valid on the new one.
- Restore to a new project is a database copy. It does not copy Storage file bytes.

**Plan limits relevant to recovery**

| Limit           | Free                       | Pro                                    |
| --------------- | -------------------------- | -------------------------------------- |
| Database size   | 500 MB per project         | 8 GB included, then $0.125/GB          |
| File storage    | 1 GB                       | 100 GB included, then $0.0213/GB-month |
| Egress          | 5 GB                       | 250 GB                                 |
| Active projects | 2                          | more, with extra project charges       |
| Pause           | after 1 week of inactivity | not paused the same way                |

Free plan allows 2 active projects. A restore rehearsal that creates a third project can fail or pause another project unless an existing non-production project is reused or the rehearsal stays local.

### Assumptions

- Both hosted projects are currently on the Free plan. The repository and earlier decisions target free tiers, but this stage did not open either dashboard.
- Development Postgres is version 17, matching `backend/supabase/config.jsonc`. Live `SHOW server_version` was not run.
- Pokkisham does not currently store application secrets in Vault. No migration creates Vault secrets. This was not confirmed on the hosted database.
- `gen_random_uuid()` is available without a custom extension on the hosted Postgres 17 database. No migration runs `CREATE EXTENSION`.

### Features that require a paid subscription

- Automatic daily database backups
- Downloadable platform backups
- Point-in-time recovery
- Restore to a new project from a platform backup
- Database size above 500 MB and Storage above 1 GB
- Keeping more than 2 projects active on Free

Even on Pro, platform backups still exclude Storage file bytes. Paid backups do not replace a document backup.

## Recovery inventory

### Reconstructable from the repository

These can be rebuilt from Git, then checked with the schema fingerprint:

- Schema `private` and all `public` application tables
- RLS policies, including the restrictive “Require a protected session” policies
- Functions, triggers, grants, and seeded permissions and system roles
- Private bucket `documents`: not public, 20 MB, PDF/JPEG/PNG/HEIC/HEIF
- Edge Functions `document-url` and `document-upload`
- Local Auth defaults in `config.jsonc`, which do **not** configure the hosted dashboard

Public tables:

- `user_profiles`
- `families`
- `family_members`
- `owner_access_confirmations`
- `permissions`
- `roles`
- `role_permissions`
- `family_memberships`
- `family_invitations`
- `record_access_grants`
- `audit_logs`
- `documents`
- `document_owners`
- `document_versions`

Identity sequence: `audit_logs.id` (`bigint generated always as identity`).

Auth dependency created by Pokkisham:

- Trigger `on_auth_user_created` on `auth.users`, calling `private.handle_new_auth_user()`

MFA dependency:

- `private.has_verified_totp()` reads `auth.mfa_factors` for `factor_type = 'totp'` and `status = 'verified'`

Storage metadata dependency:

- `storage.buckets` row for `documents`
- `storage.objects` rows for uploaded files
- `document_versions.object_path`, which clients cannot select

### Must be backed up; not reconstructable from Git

| Data                                    | Why it matters                                             |
| --------------------------------------- | ---------------------------------------------------------- |
| `auth.users` and related Auth tables    | Logins, password hashes, confirmation state                |
| `auth.mfa_factors`                      | TOTP secrets. Without them, every user must enroll again   |
| `auth.sessions` and refresh tokens      | Optional. Restoring them can keep old sessions alive       |
| `public` row data                       | Families, people, grants, audit history, document metadata |
| `storage.objects` metadata              | Paths, sizes, MIME types                                   |
| Storage object bytes                    | The documents themselves                                   |
| `supabase_migrations.schema_migrations` | Proof of which migrations were applied                     |
| Custom objects on managed schemas       | Especially `on_auth_user_created`                          |

### Must be reconfigured by hand after a restore

These are not recovered by a logical dump:

- Hosted Auth settings: confirm email, password policy, Site URL, redirect URLs, TOTP on, phone MFA off
- API keys and JWT secret. A new project gets new keys
- Database password
- Edge Function deployment and runtime secrets supplied by Supabase
- App environment files: project URL and publishable key
- SMTP, if custom mail is later enabled
- Network restrictions, SSL enforcement, and other project settings
- Encryption root key, if Vault or column encryption is in use
- Operator secrets used by backup jobs: database URL, Storage credentials, encryption key

### Application and host configuration

Needed to run the restored system, but not stored in Postgres:

- Git repository at the matching commit
- `apps/web/.env.local` and `apps/mobile/.env` with the recovery project’s public URL and publishable key
- `backend/supabase/targets.local.json`
- Vercel and mobile release settings, when those exist
- Supabase CLI login

Client apps use only the publishable key. Backup and restore jobs will need stronger credentials. Those credentials must stay out of Git, client bundles, logs, and shell history.

## What a restore must prove

A restore is not complete until all of the following are true in an isolated recovery environment:

1. Schema fingerprint matches the repository migrations.
2. Row counts and key relationships match the backup manifest.
3. RLS still hides another family’s data and another member’s private documents.
4. A restored user can sign in with the original password and TOTP factor, or the limitation is recorded if MFA secrets cannot be restored.
5. Document bytes match the backup SHA-256 values.
6. Authorized download works. Unauthorized download fails. The bucket remains private.
7. Audit logging still writes.

The local rehearsal demonstrated items 1, 2, 3, 5, and 6 for the synthetic development snapshot. Item 4 remains limited: password hashes and one restored TOTP factor were demonstrated, but original-password authentication remains unproven. Item 7, audit logging after restore, remains untested.

Until operational recovery is approved, Pokkisham must not be treated as operationally recoverable.

## Current status

Option A is implemented for development-only encrypted logical dumps, a separate Storage copy, SHA-256 manifests, and retention. A local synthetic restore rehearsal has been completed. No known-good two-copy operational backup exists. See [backup architecture](backup-architecture.md), the [runbook](disaster-recovery-runbook.md), and the [local rehearsal](local-disaster-recovery-rehearsal.md).
