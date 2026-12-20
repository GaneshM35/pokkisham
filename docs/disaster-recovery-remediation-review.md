# Disaster-recovery remediation review

**Phase 4D remediation.** Development only. Production was not contacted. No operational backup was marked successful.

This stage closed the plaintext-cleanup and manifest-verification gaps from the Phase 4D audit, corrected disaster-recovery documentation, and assessed original-password authentication. It did not create an operational backup, restore hosted projects, or begin Phase 5.

## Verdict

**PASS WITH CONDITIONS**

The requested remediation work is in place: plaintext working files are cleaned on success, failure, interrupt, and the next run; Storage verification requires a valid manifest and cannot skip checksums; operator documents now state the actual rehearsal evidence. Operational recovery remains pending.

## Files changed

- `scripts/backup/cleanup.mjs`
- `scripts/backup/verify.mjs`
- `scripts/backup/archive.mjs`
- `scripts/backup/pipeline.mjs`
- `scripts/backup/rehearsal.mjs`
- `scripts/backup/supabase-ops.mjs`
- `scripts/backup.mjs`
- `scripts/restore-local.mjs`
- `scripts/rehearsal-verify.mjs`
- `scripts/backup.test.ts`
- `docs/backup-architecture.md`
- `docs/disaster-recovery-runbook.md`
- `docs/disaster-recovery-assessment.md`
- `docs/local-disaster-recovery-rehearsal.md`
- `docs/final-disaster-recovery-review.md` (formatting only)
- `backend/backup/README.md`
- `README.md`
- `docs/disaster-recovery-remediation-review.md`

## Security controls implemented

### Plaintext temporary-file protection

Plaintext dump, Auth, Storage, document-byte, and decrypt paths now share one cleanup helper.

- Successful backup and rehearsal runs delete the working directory, including the unencrypted tar, before the archive is treated as complete.
- Failed and interrupted runs delete the same plaintext paths and do not write known-good markers.
- CLI signal handlers clean tracked plaintext paths on `SIGINT`, `SIGTERM`, and `SIGHUP` when the process can still run cleanup.
- The next backup, verify, or restore command sweeps abandoned `.work` directories and leftover Pokkisham temp directories.
- Working directories use mode 700. Working files use mode 600.
- If cleanup fails, the command reports the failure and does not mark the backup successful.
- Encrypted archives and existing recovery material are preserved.
- Cleanup deletes files. It does not claim secure erasure on SSDs.
- Logs still print counts and status only.

### Mandatory manifest verification

- Missing or malformed manifests fail closed.
- When Storage objects exist, a valid manifest is required.
- Verification checks that every expected object exists, no unexpected object exists, size matches, and SHA-256 matches.
- `npm run rehearsal:verify` now loads the rehearsal archive manifest and cannot silently skip object checksums.
- Operational `backup:verify` requires a matching secondary copy and compares the archive hash with recorded metadata.

The two-copy operational backup requirement was not weakened. Rehearsal archives remain non-operational.

## Original-password authentication assessment

Existing rehearsal evidence cannot establish original-password authentication without changing or resetting credentials.

Reasons:

- The Auth dump contains password hashes, not plaintext passwords.
- The original synthetic passwords were not available to the restore check.
- The Phase 4C Auth rehearsal reset local passwords before sign-in tests.
- Hosted development users must not be modified.
- Credentials in the existing recovery archive must not be reset.

Safe synthetic-user test design:

1. Use an isolated local Supabase stack only. Do not contact hosted development or production.
2. Create new local-only synthetic users with operator-known passwords.
3. Create a dedicated local archive of those users. Do not reuse or alter `~/PokkishamRehearsal/development/20261220T170056Z.tar.age`.
4. Restore that local archive into a clean isolated local stack.
5. Sign in with the original known passwords. Do not reset those passwords before the check.
6. Confirm that a wrong password is rejected and that the original password succeeds.
7. Discard the local users and the dedicated local archive after the test.

That test was designed in this stage and not executed.

## Tests executed and results

| Command                                 | Result                                              |
| --------------------------------------- | --------------------------------------------------- |
| `npx vitest run scripts/backup.test.ts` | 18 tests passed                                     |
| `npm run check`                         | Passed: format, lint, typecheck, and 259 unit tests |

New tests cover:

- Successful backup cleanup that preserves the encrypted archive
- Failed and interrupted backup cleanup without known-good status
- Abandoned work-directory sweep on the next run
- Cleanup failure preventing a successful backup
- Permission-based cleanup failure and tracked-path scrubbing
- Rehearsal cleanup without operational known-good
- Missing and malformed manifests
- Missing objects, unexpected objects, size mismatch, and checksum mismatch
- Refusal to skip Storage checksums when objects exist

Isolated local code tests did not require an external drive.

## Remaining gaps

- No known-good two-copy operational backup exists.
- Original-password authentication remains unproven.
- The 24-hour RPO remains unproven.
- Production recovery remains untested.
- Operational recovery approval remains pending.
- Key recovery from offline media remains unproven.
- Audit logging after restore remains untested.
- `SIGKILL` and power loss can still leave plaintext until the next sweep.
- `POKKISHAM_BACKUP_TEST=1` can still disable the same-disk secondary check.
- Restore still identifies rehearsal archives by path name rather than sidecar metadata.
- The local Auth rehearsal still mutates restored passwords and MFA state.

## Confirmations

- Production was not contacted.
- No production backup or restore was created.
- No operational backup was marked successful.
- The existing rehearsal archive remains `rehearsal-only` with `operational: false`.
- `~/PokkishamBackups` still has no known-good marker and no backup files.
- Encryption keys were not printed, regenerated, or changed.
- No real family data was used.
- No existing known-good backups were deleted.
- No migrations, functions, or hosted changes were deployed.
- Phase 5 was not started.

## Evidence that remains current

The local synthetic restore rehearsal restored 11 Auth users, 1 MFA factor, 19 families, 47 members, 12 documents, 38 versions, 10 migrations, and 18 Storage objects. All 18 Storage checksums matched. That result is not operational recovery approval.
