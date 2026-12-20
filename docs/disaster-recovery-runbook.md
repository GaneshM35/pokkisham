# Disaster-recovery runbook

**Development only.** Production project `ccvjxewrqtdzeafyslqu` must not be contacted.

A local synthetic restore rehearsal has been completed. Operational recovery approval remains pending. This runbook does not authorize production recovery, real family data, or treating Pokkisham as operationally recoverable.

## Current evidence

The Phase 4C rehearsal restored:

- 11 Auth users
- 1 MFA factor
- 19 families
- 47 members
- 12 documents
- 38 versions
- 10 migrations
- 18 Storage objects
- All 18 Storage checksums matched

Still true:

- Original-password authentication remains unproven
- The 24-hour RPO remains unproven
- Production recovery remains untested
- No known-good two-copy operational backup exists
- Operational recovery approval remains pending

The rehearsal archive is `rehearsal-only`. It is not an operational backup.

## Prerequisites

- Supabase CLI login that can reach the development project
- Docker or OrbStack running, because `supabase db dump` uses a container
- `age` and `age-keygen` (`brew install age`)
- Encryption key stored outside the backup directories
- External drive mounted for the secondary copy

Isolated local code tests do not require an external drive. Operational backup and operational verify still do.

## One-time key setup

```bash
npm run backup:keygen
```

This creates `~/.pokkisham/backup-keys/development.agekey` and prints only the public recipient.

Immediately copy the private key to:

1. A password manager
2. One offline copy that is not the backup drive

If both the Mac and those copies are lost, the backups cannot be decrypted.

Never put the key in Git, in `~/PokkishamBackups`, or on the same disk path as the only archive copy.

Do not print, regenerate, or replace an existing key unless a separate key-rotation procedure is approved.

## Create a backup

Connect the external drive, then set its backup directory. Example:

```bash
export POKKISHAM_BACKUP_SECONDARY_DIR="/Volumes/YourBackupDrive/PokkishamBackups"
npm run backup -- --target development
```

The command refuses to run when:

- `--target development` is missing
- the target is production
- the development ref is not `twtznzcaqaihjwlwyhqn`
- the encryption key is missing
- the external-drive directory is missing or on the same disk as the primary copy

A successful run writes:

- Primary: `~/PokkishamBackups/development/<backup-id>.tar.age`
- Secondary: `$POKKISHAM_BACKUP_SECONDARY_DIR/development/<backup-id>.tar.age`

The previous known-good backup stays in place until the new archive decrypts, matches its manifest, matches the secondary copy, and plaintext cleanup succeeds.

## Verify a backup

```bash
npm run backup:verify -- --target development
npm run backup:verify -- --target development --id 20261220T153045Z
```

Verification decrypts the archive with the stored key, requires a valid manifest, checks every dump and Storage object for presence, size, and SHA-256, rejects unexpected objects, and requires a matching secondary copy.

A corrupted archive, missing manifest, unexpected object, checksum mismatch, or wrong key fails closed.

## Check status and retention

```bash
npm run backup:status -- --target development
npm run backup:retain -- --target development
```

Retention keeps:

- 14 daily backups
- 8 weekly backups
- 12 monthly backups

It never deletes the last known-good backup. It runs automatically after a successful backup.

## Recover the encryption key

1. Copy the private key from the password manager or the offline copy to a machine that does not already hold the only backup.
2. Save it as `~/.pokkisham/backup-keys/development.agekey`.
3. Set file mode 600 and directory mode 700.
4. Run `npm run backup:verify -- --target development`.

If verification succeeds with the recovered key, key recovery works. If it fails, do not delete any archive.

## Rehearsal-only backup and local restore

These commands are for isolated local rehearsal only. They do not create an operational backup.

```bash
npm run backup:rehearsal -- --target development --rehearsal-only
node scripts/restore-local.mjs --archive ~/PokkishamRehearsal/development/<backup-id>.tar.age --rehearsal-only
npm run rehearsal:verify
```

Local restore writes only to `127.0.0.1`. Hosted development and production are refused.

`npm run rehearsal:verify` decrypts the rehearsal archive, loads its manifest, and checks restored Storage objects against that manifest. If Storage objects exist, checksum verification cannot be skipped.

The Phase 4C Auth checks reset local passwords after restore. A local stack used for those checks is no longer a pristine restore.

## Recover documents

The encrypted archive contains the original object bytes and a manifest of path, size, MIME type, and SHA-256. The local rehearsal restored those bytes into a private bucket and matched all 18 checksums.

That local result does not approve operational document recovery. Operational recovery still requires a known-good two-copy backup and a restore from that archive.

## Restore the application

Local restore order used by the rehearsal:

1. Create a clean local Supabase stack.
2. Restore roles, schema, Auth data, Storage metadata, application data, and migration history.
3. Recreate `on_auth_user_created`.
4. Restore Storage objects to the original paths.
5. Use the local repository Edge Functions.
6. Verify RLS, TOTP, authorized download, denied download, and Storage checksums.

Restoration must not depend on the original development database still being available. It does depend on the encrypted archive, the recovered key, and the Git commit that matches the dumped migrations.

Auth dashboard settings, API keys, JWT secret, and hosted Edge Function redeployment remain manual. A new project gets a new JWT secret. Existing sessions will not carry over.

The local rehearsal demonstrated MFA verification for the one restored factor. It did not demonstrate original-password sign-in. Authorized download after MFA used a locally enrolled factor for a different member.

## Original-password authentication

Existing rehearsal evidence cannot establish original-password authentication:

- The Auth dump contains password hashes, not plaintext passwords
- The original synthetic passwords were not available to the restore check
- The rehearsal reset local passwords before sign-in tests
- Hosted development users must not be modified
- Credentials in the existing recovery archive must not be reset

A later safe test must use new local-only synthetic users with operator-known passwords, restore those users into an isolated local stack, and sign in with the original passwords. That test must not touch hosted development users or the existing rehearsal archive.

## Emergency checklist

1. Confirm the incident is not a request to touch production.
2. Locate the latest known-good encrypted archive on the Mac or the external drive.
3. Recover the encryption key from the password manager or offline copy.
4. Verify the archive with `npm run backup:verify`.
5. Do not delete older backups.
6. Stop unless a reviewed local restore is explicitly required. Operational restore is not approved.

If no known-good operational backup exists, there is no operational recovery archive to restore.

## Backup schedule

Run a manual backup at least daily while development data matters:

```bash
npm run backup -- --target development
```

The Mac does not need to stay on between backups. A day without a successful backup misses the 24-hour RPO target. That RPO remains unproven.

## Known limitations

- A local synthetic restore rehearsal has been completed. Operational recovery is not approved.
- Original-password authentication remains unproven.
- The 24-hour RPO remains unproven.
- Production recovery remains untested.
- No known-good two-copy operational backup exists.
- Free-plan Supabase does not provide automatic backups or PITR.
- Auth dashboard settings, API keys, database password, and Edge Function deployment are not inside the archive.
- A new project gets a new JWT secret. Existing sessions will not carry over.
- Only one MFA factor existed in the source snapshot.
- Storage CLI download currently requires the CLI `--experimental` flag.
- Daily backups can lose up to 24 hours of changes.
- An external drive that is not connected prevents a successful operational backup.
- Current development data is synthetic. This runbook does not authorize real family documents.
- Plaintext cleanup deletes working files. It does not claim secure erasure on SSDs.

## Estimated monthly cost

**$0.** The design uses the existing Free plan, local disk, an operator-owned external drive, and `age`.
