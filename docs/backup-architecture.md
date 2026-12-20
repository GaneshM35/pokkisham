# Backup architecture

**Phase 4B, Stage 2 implemented.** Restore is not implemented yet. See the [disaster-recovery assessment](disaster-recovery-assessment.md) for the Stage 1 inventory and the [runbook](disaster-recovery-runbook.md) for the operator commands.

The design goal is a recoverable Pokkisham environment: database, Auth, Storage bytes, migrations, Edge Functions, and the settings that Git cannot rebuild. Stage 2 implements the encrypted backup half of that goal. A backup is not treated as recoverable until Stage 3 and Stage 4 restore it.

## Stage 2 decision

Option A is implemented:

- Logical dumps of roles, application schema, application data, Auth data, Storage metadata, and migration history
- A separate copy of every `documents` object, with SHA-256 verification
- Encryption with `age` before a backup is stored
- Primary copy on this Mac
- Secondary copy on a separate external drive
- No paid provider, no Pro plan, and no PITR

Production project `ccvjxewrqtdzeafyslqu` is blocked. Backup commands accept only `--target development` and only project `twtznzcaqaihjwlwyhqn`.

## What one successful backup contains

Each successful run produces one backup id, for example `20261220T153045Z`.

Unencrypted working files exist only in a private temporary directory and are deleted after encryption and verification:

| File                                     | Contents                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `roles.sql`                              | Database roles                                                                       |
| `schema.sql`                             | Application schema, including RLS, functions, and triggers in `public` and `private` |
| `app-data.sql`                           | `public` and `private` table data, including document versions                       |
| `auth-data.sql`                          | Auth users, identities, MFA factors, and related Auth rows                           |
| `storage-metadata.sql`                   | `storage.buckets` and `storage.objects` metadata                                     |
| `history-schema.sql`, `history-data.sql` | `supabase_migrations`                                                                |
| `auth-custom.sql`                        | Custom trigger `on_auth_user_created`                                                |
| `storage/documents/...`                  | Original object bytes at the original object paths                                   |
| `manifest.json`                          | Counts, migration versions, file hashes, and object records                          |

The encrypted archive is `development/<backup-id>.tar.age`. A public sidecar records only the backup id, status, sizes, and archive checksum. Object paths stay inside the encrypted archive.

Ordinary logs print the backup id, object count, and archive size. They do not print secrets, object paths, or document names.

## Separate backup processes

`npm run backup -- --target development` runs these processes in order:

1. Read the development inventory.
2. Dump the PostgreSQL application database and migration history.
3. Dump Auth data and the custom Auth trigger.
4. Dump Storage metadata and document-version-related rows already included in application data.
5. Copy Storage object bytes.
6. Compare the inventory before and after the copy. A change fails the backup.
7. Verify dump markers, COPY counts, object sizes, and SHA-256 checksums.
8. Encrypt, decrypt, and re-check the manifest.
9. Copy the encrypted archive to the external drive and compare checksums.
10. Mark the backup good, then apply retention.

A backup is not marked good until every step passes.

## Database and Auth dumps

The dumps use `supabase db dump --remote=twtznzcaqaihjwlwyhqn`. The CLI link is ignored. The database password is not placed on the command line.

Default schema dumps exclude Supabase-managed schemas. That is why Auth data, Storage metadata, migration history, and `on_auth_user_created` are dumped separately.

The Auth dump includes password hashes and MFA factor secrets. It is confidential even before encryption, and it is encrypted before storage.

Managed Auth and Storage schema objects that Supabase recreates on a new project are not treated as application schema. Stage 3 will document the restore order.

## Storage backup

Database backups do not contain document bytes. The Storage process downloads the private `documents` bucket through the Supabase CLI, using the operator's existing CLI login. It does not make the bucket public and does not change Storage policies.

Verification fails if:

- the bucket is public
- a metadata row has no downloaded bytes
- downloaded bytes have no metadata row
- an available document version has no object
- a size or SHA-256 value differs from Storage metadata, document history, or the manifest
- the object list changes during the backup

Rejected or pending versions are copied when their objects still exist. Missing objects for non-available versions are allowed.

## Encryption and key recovery

Tool: [`age`](https://age-encryption.org/) 1.4.

- Private key: `~/.pokkisham/backup-keys/development.agekey`, mode 600
- The key must stay outside the repository and outside both backup directories
- `npm run backup:keygen` creates the key and prints only the public recipient
- Recovery works only if the private key also exists in a password manager and on offline media

After encryption, the archive is decrypted with the stored key and the manifest is checked again. A backup that cannot be decrypted is discarded.

Losing the key makes every encrypted backup unusable.

## Storage locations

| Copy      | Default location                                                       |
| --------- | ---------------------------------------------------------------------- |
| Primary   | `~/PokkishamBackups/development/`                                      |
| Secondary | `POKKISHAM_BACKUP_SECONDARY_DIR` or `backend/backup/config.local.json` |
| Key       | `~/.pokkisham/backup-keys/development.agekey`                          |

The secondary directory must exist, must not sit inside the primary directory, and must be on a different disk. If the external drive is absent, the command stops and does not mark a backup good.

Override paths with `POKKISHAM_BACKUP_DIR`, `POKKISHAM_BACKUP_SECONDARY_DIR`, and `POKKISHAM_BACKUP_KEY_FILE`.

## Retention

- 14 daily backups
- 8 weekly backups
- 12 monthly backups

A weekly or monthly backup is a retained daily backup, not a second copy of the same bytes. Retention never deletes the newest good backup or the recorded known-good backup. Retention runs only after a new backup has been verified and copied to the external drive.

## Schedule

Preferred operating rhythm:

- Daily database, Auth, and Storage backup
- Verification immediately after the backup
- External drive connected for the secondary copy

The Mac does not have to stay on for a manual backup. A missed day misses the 24-hour RPO target. Unattended daily runs without an always-on machine are not reliable. No paid scheduler was added.

Manual fallback:

```bash
npm run backup -- --target development
npm run backup:verify -- --target development
```

## Safety

- Explicit `--target development` is required
- Production is refused before any dump or Storage command
- Source data is only read
- Backup directories, archives, and key files are gitignored
- Service-role keys are not used by the apps
- Plaintext working files are removed after success, failure, or interrupt

## Costs

| Item                                                   | Monthly cost |
| ------------------------------------------------------ | ------------ |
| Supabase Free plan                                     | $0           |
| Local encrypted backups and an existing external drive | $0           |
| `age`                                                  | $0           |

No paid infrastructure was introduced.

## Not done in Stage 2

- Restore into a clean environment
- Demonstrated Auth or MFA recovery
- Demonstrated Storage restore with original file bytes
- Measured RPO and RTO

Those belong to Stages 3 and 4. Do not treat the current backups as proven recoverable until that rehearsal succeeds.
