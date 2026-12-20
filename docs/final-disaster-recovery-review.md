# Final disaster-recovery review

**Read-only audit of Phase 4B backup implementation and Phase 4C local rehearsal.**

This review inspected the backup scripts, configuration, documentation, tests, rehearsal metadata, and the isolated local restore environment. It did not modify code, schemas, backup files, or hosted projects. Production was not contacted.

## Overall verdict

**PASS WITH CONDITIONS**

The backup design is directionally sound. Development targeting is explicit, production is refused, archives are encrypted before storage, Storage bytes are copied separately, SHA-256 manifests are checked, and rehearsal-only backups are not marked operationally successful. The local rehearsal demonstrated that a development snapshot can be restored into an isolated local Supabase stack.

Pokkisham is not yet operationally recoverable. No two-copy operational backup exists, original-password authentication was not proven, the operator runbook is stale, and several verification and plaintext-cleanup gaps remain. Real family data must not be introduced until the conditions below are closed.

## Evidence classification

| Claim                                         | Classification               | Evidence                                                                    |
| --------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------- |
| 11 Auth users restored                        | Demonstrated                 | Rehearsal report, archive metadata, current local count                     |
| 1 MFA factor restored                         | Demonstrated at restore time | Rehearsal report and restore verification                                   |
| Restored TOTP secret completed verification   | Demonstrated                 | Local Auth rehearsal produced AAL2 from the restored factor                 |
| Original-password sign-in                     | Untested                     | Plaintext passwords were unknown; hashes only were confirmed                |
| Sign-in after local password reset            | Partially demonstrated       | Local rehearsal reset passwords, then signed in                             |
| 19 families, 47 members                       | Demonstrated                 | Rehearsal report and current local count                                    |
| 12 documents, 38 versions                     | Demonstrated                 | Rehearsal report and current local count                                    |
| 10 migration versions                         | Demonstrated                 | Rehearsal report and current local count                                    |
| 18 Storage objects and 18 matching checksums  | Demonstrated                 | Restore verification against the rehearsal manifest                         |
| RLS remained enabled; bucket remained private | Demonstrated locally         | Restore verification and authorization checks                               |
| Authorized download after MFA                 | Partially demonstrated       | Download succeeded only after a local TOTP enrollment for a document member |
| Audit logging still writes after restore      | Untested                     | Required by the assessment; not recorded in the rehearsal                   |
| Production recovery                           | Untested                     | Production was not contacted                                                |
| 24-hour RPO                                   | Not demonstrated             | No operational daily backup schedule was proven                             |
| Two-copy operational backup                   | Pending                      | No known-good operational backup exists                                     |
| Key recovery from offline media               | Pending                      | Key exists on this Mac; offline copy was not proven                         |

Current local state after the Auth rehearsal is not identical to the restore snapshot: the local database now has 2 verified TOTP factors because the download test enrolled a second factor. That later mutation does not change the restore result of 1 factor.

## Verification checklist

| #   | Requirement                                                           | Result                                                                                                                                                                                                                                                   |
| --- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Production backup and restore operations are explicitly blocked       | Pass. Backup target resolution refuses every target except development and locks the Tokyo development ref. Restore accepts only the local database URL.                                                                                                 |
| 2   | Development backup requires explicit target selection                 | Pass. Missing `--target` fails closed.                                                                                                                                                                                                                   |
| 3   | Rehearsal-only backups cannot be mistaken for operational backups     | Pass with conditions. Rehearsal archives use a separate directory, `status: rehearsal-only`, and `operational: false`. Operator docs still mix Stage 2 and Phase 4C language.                                                                            |
| 4   | Encryption happens before backup storage                              | Pass. Plaintext is written to a private work directory, then `age` encrypts the archive before it is stored as `.tar.age`.                                                                                                                               |
| 5   | Encryption keys are never included in archives                        | Pass, based on code path. The tar is built from the work directory only. The key lives outside the repository and backup directories, mode 600.                                                                                                          |
| 6   | Database and Auth recovery procedures are accurately documented       | Fail for operator docs. The rehearsal report is accurate. The runbook, architecture note, and assessment still say restore and MFA recovery are unproven.                                                                                                |
| 7   | Storage objects are independently backed up and verified              | Pass. Object bytes are copied separately from database metadata and hashed.                                                                                                                                                                              |
| 8   | SHA-256 manifests detect missing, unexpected, and corrupted objects   | Pass at backup time. Restore verification detects missing or corrupted objects when a manifest is supplied. The published `rehearsal:verify` command does not load that manifest. Decrypted-archive verification does not reject unexpected extra files. |
| 9   | Retention cannot delete the last known-good backup                    | Pass in code. Retention ignores non-`good` backups and always keeps the known-good id. No operational known-good backup currently exists, so this has not been exercised on real archives.                                                               |
| 10  | External secondary-copy verification checks separate physical storage | Partial. Operational backup requires a secondary directory on a different `st_dev`. A same-disk path was refused. No external drive was available, and no operational secondary copy was created.                                                        |
| 11  | Interrupted operations do not leave misleading successful status      | Pass with conditions. Interrupted operational backups are not marked known-good. Interrupted local restore leaves an incomplete local database and does not claim success. Failed or interrupted runs can still leave plaintext working files.           |
| 12  | Restoration does not silently weaken RLS or Storage privacy           | Pass for the local rehearsal. RLS remained enabled and the bucket remained private. Restore does not run those checks automatically.                                                                                                                     |
| 13  | MFA recovery instructions reflect the demonstrated results            | Fail for the runbook. The rehearsal report correctly limits the MFA claim. The runbook still says MFA recovery has not been demonstrated.                                                                                                                |
| 14  | Password reset and user recovery limitations are documented           | Pass in the rehearsal report. Incomplete in the runbook.                                                                                                                                                                                                 |
| 15  | No secrets or sensitive document contents appear in logs              | Pass with conditions. Normal progress logs print counts only. Restore SQL failures can print schema object names. An uncaught Auth JSON parse error could print query output.                                                                            |

## Critical findings

No critical finding was identified that would send backups to production, store archives unencrypted, or place the encryption key inside an archive.

## High-priority findings

1. **No operational backup exists.** `~/PokkishamBackups` has no known-good archive and currently contains no backup files. The rehearsal archive is single-copy and correctly marked non-operational. Until a verified primary and external secondary copy exist, the 24-hour RPO is unmet.

2. **Operator documentation is stale and contradictory.** `docs/disaster-recovery-runbook.md`, `docs/backup-architecture.md`, and `docs/disaster-recovery-assessment.md` still say restore, MFA recovery, and Storage byte recovery are unproven. The README still points operators at the stale runbook. An operator following the runbook would stop before the demonstrated local restore procedure.

3. **Original-password authentication was not proven.** The rehearsal confirmed password hashes and rejected a wrong password. It then reset local passwords to continue Auth and MFA tests. That is not evidence that restored users can sign in with their original passwords.

4. **Published local verification is incomplete.** `npm run rehearsal:verify` calls `verifyLocalRestore()` with no manifest, so it checks counts, RLS, and bucket privacy, but not the 18 object checksums. Checksum proof exists only in the ad-hoc rehearsal procedure.

5. **Plaintext cleanup is incomplete.** `scripts/backup.mjs` scrubs `~/PokkishamBackups/.work` on SIGINT or SIGTERM. A rehearsal backup writes plaintext to `~/PokkishamRehearsal/.work`. Separately, both backup pipelines write the unencrypted tar beside the work directory and delete only the work subdirectory on failure. A failed encrypt, decrypt-verify, or rehearsal interrupt can leave dumps and document bytes unencrypted on disk.

## Medium-priority findings

1. **Secondary-copy proof is incomplete.** The code refuses a secondary directory on the same `st_dev`, and a same-disk path was refused during Stage 2. Separate physical storage was never demonstrated with a mounted external drive. A disk image or APFS volume can present a different device id while remaining on the same hardware. Unit tests always allow same-device secondary copies and do not assert the refusal path.

2. **`POKKISHAM_BACKUP_TEST=1` disables the same-disk check.** That flag is intended for unit tests. If it is set in an operator shell, operational backup can treat same-disk storage as a secondary copy.

3. **Operational verify does not require the secondary copy unless a secondary directory is configured.** If `POKKISHAM_BACKUP_SECONDARY_DIR` is unset, `backup:verify` can succeed against the primary archive alone.

4. **`backup:verify` does not compare the archive hash with the recorded metadata hash.** It decrypts and checks the manifest, then only confirms that the computed hash string is 64 characters long. The success message says the archive hash matches the file.

5. **Manifest verification does not reject unexpected extra files.** Backup-time Storage verification detects unexpected objects. After decryption, `verifyManifest` checks listed files and objects, but not extra files that are absent from the manifest.

6. **Local Auth rehearsal mutates the restored environment.** It resets passwords and enrolls an extra TOTP factor. That is acceptable for a disposable local stack, but the runbook must say that a restored environment used for Auth testing is no longer a pristine restore.

7. **Authorized download was not proven with the restored MFA factor.** The restored factor belonged to a user with no available document. Download authorization was proven with another member after local TOTP enrollment.

8. **Key recovery from offline media was not demonstrated.** The key exists on this Mac with mode 600 and directory mode 700. This audit did not confirm a password-manager or offline copy. Unit tests proved decryption after copying the key file; they did not prove loss of this Mac.

9. **Restore failure output can include schema object names.** `sanitize()` redacts URLs, JWTs, age secrets, and UUIDs. It does not redact table or function names from `psql` errors.

10. **Auth rehearsal query failures can leak row contents.** `rehearsal-auth.mjs` parses MFA secrets and emails from `psql` output. If that output is not valid JSON, the uncaught parse error can include the query text. Progress logs themselves print pass/fail counts only.

11. **Restore does not inspect archive metadata.** The restore command accepts an archive if the path contains `PokkishamRehearsal` or `rehearsal`. It does not require `purpose: rehearsal-only` or `operational: false`.

12. **Audit logging after restore was not verified.** The Stage 1 assessment requires that audit logging still write after restore. The Phase 4C report does not record that check.

## Low-priority findings

1. Local restore selects any Docker container matching `supabase_db_`. A second local stack could be targeted by mistake.
2. A failed rehearsal can leave an encrypted archive without metadata if encryption succeeds and later verification fails.
3. Host `psql` is not installed. Restore currently depends on `psql` inside the local database container.
4. Storage download still depends on the Supabase CLI `--experimental` flag.
5. `docs/disaster-recovery-assessment.md` still describes restore as outstanding, and its opening Stage 1 text is no longer the current project state.
6. Restore exposes `--skip-data` and `--stop-after`. Those flags are useful for failure tests, but they are not operator-safe defaults.
7. `.gitignore` excludes `backups/`, `*.tar.age`, and `*.agekey`. The operational and rehearsal directories live outside the repository, which is the intended layout.

## Backup security assessment

The operational backup path is the stronger of the two implemented modes. It requires `--target development`, refuses production, encrypts with `age`, separates the key from backup directories, verifies dump markers and object checksums, and marks a backup good only after secondary-copy checksum comparison.

Plaintext exists during collection, in a mode-700 work directory. The stored archive is encrypted. The public metadata sidecar records counts and checksums, not object paths. No `AGE-SECRET-KEY` material was found in the repository or reviewed documentation.

The main residual risks are operational and cleanup-related: no successful two-copy backup has been taken, key escrow was not proven, and failed or interrupted runs can leave plaintext working files.

Rehearsal mode correctly refuses to write known-good markers or run retention. It must remain a testing tool. The rehearsal archive currently present is `20261220T170056Z`, status `rehearsal-only`, `operational: false`, 18 objects, 11 Auth users, 1 MFA factor.

## Restoration assessment

The local restore restored roles, application schema, Auth data, Storage metadata, application data, migration history, the custom Auth trigger, and document bytes into `127.0.0.1`. Hosted development and production were not restore targets.

Demonstrated local results:

- Database objects, relationships, constraints, functions, triggers, policies, and migration history were present after restore.
- 18 Storage objects were uploaded and matched the manifest checksums.
- RLS remained enabled.
- The `documents` bucket remained private.
- Family isolation and download authorization held in the local checks.

Not demonstrated:

- Restore into a replacement hosted project
- Restore of hosted Auth dashboard settings, API keys, or JWT secret
- Hosted Edge Function redeployment
- Restore from an operational known-good archive
- Audit-log writes after restore
- Production recovery

The restore procedure is destructive to the local stack. An interrupted restore leaves that local database incomplete. That is acceptable only because the target is isolated and disposable.

## MFA and Auth recovery assessment

Demonstrated:

- 11 Auth user rows and password hashes restored
- Wrong password rejected
- 1 verified TOTP factor restored
- The restored TOTP secret completed challenge and verify and produced AAL2

Partially demonstrated:

- A restored user could sign in after a local password reset
- Document download worked after MFA, using a locally enrolled factor for a different member

Not demonstrated:

- Original-password authentication
- MFA recovery for the other 10 users, who had no factor in the source snapshot
- Hosted Auth setting recovery
- Session continuity across a new JWT secret
- Lost-authenticator operator recovery as part of this disaster-recovery rehearsal

The rehearsal report states these limits correctly. The runbook does not. `docs/operations/mfa-recovery.md` describes lost-authenticator recovery for a live development project; it is not a restore procedure and was not part of the Phase 4C proof.

## Remaining operational requirements

Before Pokkisham can be treated as operationally recoverable:

1. Copy the encryption key to a password manager and one offline copy, then prove decryption with that recovered copy.
2. Create a real operational backup with primary and external secondary copies.
3. Verify that backup, including secondary checksum match.
4. Keep the rehearsal archive labeled non-operational.
5. Update the runbook to the demonstrated local restore procedure and its limits.
6. Establish and observe the daily backup schedule before claiming a 24-hour RPO.
7. Rehearse restore from the operational archive, not only from the single-copy rehearsal archive.
8. Prove original-password authentication, or document a controlled password-reset recovery path.
9. Prove MFA recovery for representative users, including a user who can download a document with the restored factor.
10. Document manual recovery of Auth settings, API keys, JWT secret, and Edge Functions.
11. Close plaintext-cleanup and verification gaps before treating backups as confidential operational artifacts.

## Recommendations before real family data is introduced

1. Do not introduce real family financial data or documents yet.
2. Close the high-priority findings first: operational two-copy backup, key escrow, runbook accuracy, plaintext cleanup, and manifest-based verification.
3. Repeat the restore rehearsal from the operational archive.
4. Keep production blocked.
5. Treat the Phase 4C result as a successful local proof of concept, not as disaster-recovery approval.

## Audit scope notes

Inspected:

- `scripts/backup.mjs`, `scripts/backup/`, `scripts/restore-local.mjs`, `scripts/rehearsal-verify.mjs`, `scripts/rehearsal-auth.mjs`
- `backend/backup/`
- `docs/backup-architecture.md`, `docs/disaster-recovery-assessment.md`, `docs/disaster-recovery-runbook.md`, `docs/local-disaster-recovery-rehearsal.md`
- `scripts/backup.test.ts` and package scripts
- Rehearsal metadata, key-file permissions, and local restore counts

Not done:

- No production contact
- No hosted development writes
- No decryption of the rehearsal archive during this audit
- No reading of the encryption key material
- No Phase 5 work
