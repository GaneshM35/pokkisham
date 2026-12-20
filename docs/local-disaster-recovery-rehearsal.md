# Local disaster-recovery rehearsal

**Phase 4C.** This is a restoration rehearsal, not an operational backup approval.

The rehearsal restored a development snapshot into an isolated local Supabase stack. Hosted development was read only. Production was not contacted. No operational backup was marked good.

Current evidence from that rehearsal:

- 11 Auth users, 1 MFA factor, 19 families, 47 members, 12 documents, 38 versions, 10 migrations, and 18 Storage objects were restored
- All 18 Storage checksums matched
- Original-password authentication remains unproven
- The 24-hour RPO remains unproven
- Production recovery remains untested
- No known-good two-copy operational backup exists
- Operational recovery approval remains pending

## 1. Environment used

- Operator Mac
- Docker / OrbStack, started for this rehearsal
- Local Supabase CLI stack from `backend/supabase/config.jsonc`
- Local API: `http://127.0.0.1:54321`
- Local database: `127.0.0.1:54322`
- Host `psql` was not installed. Restore used `psql` inside `supabase_db_backend`.
- `age` 1.4 for encryption and decryption

Missing at the start of the rehearsal:

- Docker daemon was not running
- Local Supabase stack was not running
- Host `psql` was not installed
- No external drive was mounted

## 2. Backup source

Read-only source: development project `twtznzcaqaihjwlwyhqn`.

Rehearsal archive:

- `~/PokkishamRehearsal/development/20261220T170056Z.tar.age`
- Size: 637,195 bytes
- Status: `rehearsal-only`
- Operational flag: false

The archive contains roles, application schema, application data, Auth data, Storage metadata, migration history, the custom Auth trigger, document bytes, and a SHA-256 manifest.

## 3. Whether rehearsal-only backup was required

Yes. The operational backup command still requires a secondary copy on a separate disk. That rule was not weakened.

A separate rehearsal mode was added:

```bash
npm run backup:rehearsal -- --target development --rehearsal-only
```

It writes only to `~/PokkishamRehearsal`, never writes `known-good.json`, and never runs retention.

## 4. Database restoration result

Restore command:

```bash
node scripts/restore-local.mjs --archive ~/PokkishamRehearsal/development/20261220T170056Z.tar.age --rehearsal-only
```

Restored and verified:

| Item                          | Result                                          |
| ----------------------------- | ----------------------------------------------- |
| Auth users                    | 11                                              |
| Families                      | 19                                              |
| Family members                | 47                                              |
| Documents                     | 12                                              |
| Document versions             | 38                                              |
| Migration history             | 10 versions, matching the repository migrations |
| Public/private functions      | 71                                              |
| Application triggers          | 16                                              |
| RLS policies                  | 29                                              |
| Constraints                   | 97                                              |
| Orphan family members         | 0                                               |
| Orphan document versions      | 0                                               |
| `on_auth_user_created`        | Present                                         |
| RLS disabled on public tables | 0                                               |

## 5. Auth restoration result

- 11 user records restored
- 11 password hashes present
- Wrong password was rejected
- Original plaintext passwords are unknown, so original-password sign-in was **not** demonstrated
- After a local password reset, a restored user could sign in and received an AAL1 session

Password hashes surviving restore is not the same as proving that every original password still works. That remains unproven.

Existing rehearsal evidence cannot establish original-password authentication without changing credentials. The Auth archive contains hashes, the original plaintext passwords were not available to the restore check, and the rehearsal reset local passwords before sign-in. Hosted development users must not be modified, and credentials in this recovery archive must not be reset.

A later safe test must create new local-only synthetic users with operator-known passwords, restore those users into an isolated local stack, and sign in with the original passwords. That test must not use hosted development users or this rehearsal archive.

## 6. MFA restoration result

What was restored:

- 1 verified TOTP factor row
- The factor secret verified successfully against local Auth
- Challenge and verify produced an AAL2 session

What was not restored or not demonstrated:

- Original password login for that user
- Hosted Auth dashboard settings
- Hosted JWT secret and API keys
- MFA for the other 10 restored users, who had no factor in the source snapshot

The restored MFA user belonged to a family with no available document. Authorized download was therefore tested with a different restored member after a **local** TOTP enrollment. That download test does not mean every user's original authenticator was proven.

A restored MFA row is not enough by itself. In this rehearsal, the restored secret actually completed TOTP verification.

## 7. Storage restoration result

- Private `documents` bucket recreated
- Bucket remained private
- 18 objects uploaded to the original paths
- Object count matched the manifest

## 8. Document checksum results

All 18 restored objects matched the backup manifest size and SHA-256. Original file bytes were verified after restore.

## 9. Security verification

- RLS remained enabled on public tables
- Private Storage remained private
- Anonymous Storage download failed
- Anonymous `document-url` call returned 401
- AAL1 download was denied
- Outsider download returned 403
- Outsider could not read the target family
- Authorized AAL2 download returned 200

## 10. Actual restoration time

| Step                                            | Time               |
| ----------------------------------------------- | ------------------ |
| Rehearsal backup from development               | about 123 seconds  |
| Local restore of database, Auth, and 18 objects | 1.3 to 1.7 seconds |
| Local verification                              | under 2 seconds    |

These times are for the current synthetic development dataset only.

## 11. RPO/RTO demonstrated

- Demonstrated restore point: the rehearsal snapshot `20261220T170056Z`
- Demonstrated local restore time: under 2 seconds for this dataset
- Same-day RTO target: met for this local rehearsal
- 24-hour RPO: not demonstrated as an operational backup schedule

This rehearsal does not approve operational recovery.

## 12. Remaining limitations

- No operational two-copy backup exists yet
- Original passwords were not demonstrated
- Only one MFA factor existed in the source snapshot
- Hosted Auth settings, API keys, and JWT secret are not part of the archive
- Edge Functions ran from the local repository, not from a hosted redeploy
- Dashboard configuration is still manual
- Local restore used a clean local stack, not a hosted recovery project
- Production recovery was not tested and must not be inferred from this rehearsal
- Failure tests covered wrong key, corrupted archive, missing object, bad checksum, interrupted restore, and incomplete data restore

## Failure tests

| Scenario                             | Result                                 |
| ------------------------------------ | -------------------------------------- |
| Wrong encryption key                 | Failed closed                          |
| Corrupted encrypted archive          | Failed closed                          |
| Missing document object              | Verification failed                    |
| Incorrect checksum                   | Verification failed                    |
| Interrupted restoration after schema | Restore stopped; local data incomplete |
| Incomplete database restoration      | Verification failed                    |

After the failure tests, a full local restore was repeated and verification passed again.
