# Disaster-recovery runbook

**Phase 4B, Stage 2.** This runbook covers backup creation, verification, encryption-key recovery, and retention. Restore has not been implemented or rehearsed. Do not claim that Pokkisham can be recovered until Stages 3 and 4 succeed.

Development only. Production project `ccvjxewrqtdzeafyslqu` must not be contacted.

## Prerequisites

- Supabase CLI login that can reach the development project
- Docker or OrbStack running, because `supabase db dump` uses a container
- `age` and `age-keygen` (`brew install age`)
- Encryption key stored outside the backup directories
- External drive mounted for the secondary copy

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

The previous known-good backup stays in place until the new archive decrypts, matches its manifest, and matches the secondary copy.

## Verify a backup

```bash
npm run backup:verify -- --target development
npm run backup:verify -- --target development --id 20261220T153045Z
```

Verification decrypts the archive with the stored key, checks every dump and Storage object against the manifest, and checks the secondary copy when that directory is configured.

A corrupted archive or the wrong key fails closed.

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

## Recover documents

Document recovery is not implemented in Stage 2. The encrypted archive contains the original object bytes and a manifest of path, size, MIME type, and SHA-256. Stage 3 will restore those bytes into a private bucket and verify the checksums.

Until that restore is demonstrated, Storage recovery is not complete.

## Restore the application

Restore is Stage 3. The planned order is:

1. Create a clean recovery environment. Prefer a local Supabase stack.
2. Restore roles, schema, Auth data, Storage metadata, application data, and migration history.
3. Recreate `on_auth_user_created`.
4. Restore Storage objects to the original paths.
5. Redeploy Edge Functions and reapply Auth dashboard settings and new API keys.
6. Verify RLS, TOTP, authorized download, denied download, and audit writes.

Restoration must not depend on the original development database still being available. It does depend on the encrypted archive, the recovered key, and the Git commit that matches the dumped migrations.

Auth recovery, MFA recovery, and Storage byte recovery remain unproven.

## Emergency checklist

1. Confirm the incident is not a request to touch production.
2. Locate the latest known-good encrypted archive on the Mac or the external drive.
3. Recover the encryption key from the password manager or offline copy.
4. Verify the archive with `npm run backup:verify`.
5. Do not delete older backups.
6. Stop. Full restore waits for the Stage 3 procedure.

## Backup schedule

Run a manual backup at least daily while development data matters:

```bash
npm run backup -- --target development
```

The Mac does not need to stay on between backups. A day without a successful backup misses the 24-hour RPO target.

## Known limitations

- No restore rehearsal has been done.
- Free-plan Supabase does not provide automatic backups or PITR.
- Auth dashboard settings, API keys, database password, and Edge Function deployment are not inside the archive.
- A new project gets a new JWT secret. Existing sessions will not carry over.
- MFA recovery depends on restoring `auth.mfa_factors` and has not been demonstrated.
- Storage CLI download currently requires the CLI `--experimental` flag.
- Daily backups can lose up to 24 hours of changes.
- An external drive that is not connected prevents a successful backup.
- Current development data is synthetic. This runbook does not authorize real family documents.

## Estimated monthly cost

**$0.** Stage 2 uses the existing Free plan, local disk, an operator-owned external drive, and `age`.
