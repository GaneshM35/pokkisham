# Phase 5C.3 final QA report

**Final Document Vault integration and security QA.** Web and Android, development only.

Development only. Production was not contacted. No production deployment. Synthetic data only. No real family documents. No paid services. Existing deployed migrations were not modified. Backup architecture was not changed. Reminders were not implemented. Insurance and investment modules were not started. Security rules were not weakened. Phase 5D was not started.

Date: 22 December 2026.

## Verdict

**PASS WITH CONDITIONS**

The Document Vault lifecycle, authorization, session, and cross-platform checks passed on web and Android against hosted development. `npm run check` and `npm run test:hosted` passed. Remaining conditions are listed under outstanding issues. iOS was not tested. Real family documents must still wait.

## Scope and boundaries

| Item        | Result                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------- |
| Environment | Local web app at `http://localhost:3000` and Android debug app against hosted **development** |
| Data        | Synthetic QA accounts and synthetic PDF bytes only                                            |
| Production  | Not contacted. No production deploy.                                                          |
| Migrations  | None deployed or edited during this QA                                                        |
| Phase 5D    | Not started                                                                                   |
| iOS         | Not tested. Xcode and `simctl` are unavailable.                                               |

The Supabase CLI still labels the existing project “production”. That is Supabase’s name for the project’s default branch. The explicit target was development (`twtz…hqn`). See `docs/operations/environments.md`.

QA identities (synthetic, `@example.com`): owner, admin, editor, and viewer on Family A (`E2E a5364501 QA Family`); outsider owner on Family B (`E2E a5364501 QA Other`). Passwords and TOTP secrets are not recorded here.

Synthetic records created or edited in this QA:

- `QA 5C.3 lifecycle passport edited`, shared. Versions 1–3 available. Versions 4 and 5 rejected. Current version 3.
- `QA 5C.3 web created insurance`, private. Versions 1 and 2 available. Current version 2.
- `QA 5C.3 loginless person`, a Family A person without a login.

Existing synthetic records from earlier phases remain, including the private photo and the 5C.2 passport.

## Task 1 — Complete document lifecycle

Synthetic data only. API, web, and Android all exercised the same hosted records.

| Check                            | Result | Evidence                                                                                                                                                         |
| -------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document creation                | Pass   | API created the lifecycle passport. Web created the private insurance record.                                                                                    |
| Initial file upload              | Pass   | Lifecycle Version 1 stored as available. Web insurance Version 1 stored. Upload response was `{versionId, versionNumber}` only.                                  |
| Metadata editing                 | Pass   | Title became `QA 5C.3 lifecycle passport edited`. Web later saved description and tags. Android later saved a further description edit.                          |
| Description and tags             | Pass   | After refresh, web and Android both showed `Synthetic 5C.3 lifecycle record, edited on web and confirmed on Android.` and tags `qa · 5c3 · lifecycle · web`.     |
| Expiry and renewal dates         | Pass   | Lifecycle dates stayed `10 Jan 2027` / `1 Jan 2027` after later versions. Insurance dates `1 Jun 2028` / `1 May 2028` displayed on web.                          |
| Version history                  | Pass   | Lifecycle versions 1–3 remained available. Versions 4 and 5 stayed rejected and had no download control.                                                         |
| Renewal upload                   | Pass   | Version 2 was a new file. Version 1 stayed downloadable. Insurance Version 2 likewise kept Version 1.                                                            |
| Multiple consecutive versions    | Pass   | Lifecycle versions 1, 2, and 3 all completed. Current version after consecutive uploads was Version 3.                                                           |
| Historical version downloads     | Pass   | Owner historical Version 1 download returned the original synthetic PDF bytes. Android cached `b19c9a6c-…pdf` (28 B, `%PDF`).                                    |
| Current version selection        | Pass   | Owner set current to Version 2, then restored Version 3. Insurance was switched to Version 1 and restored to Version 2.                                          |
| Document sharing                 | Pass   | Privacy shared. Editor received edit. Viewer received view. Share pickers listed only active Family A members other than the caller.                             |
| Access revocation                | Pass   | Owner revoked the viewer grant on web. Viewer list total became 0. Direct URL 404 with no title. Current and historical downloads `403 {"error":"Not allowed"}`. |
| Historical versions after revoke | Pass   | Versions 1–3 remained available to the owner and editor. The revoked viewer could not download them.                                                             |

Failed and interrupted uploads did not create accessible versions. Interrupted finish returned 422, the version stayed rejected, and download returned 403. A disguised file was rejected the same way.

## Task 2 — Authorization and privacy

Separate synthetic identities. TOTP required.

| Check                                             | Result | Evidence                                                                                                                                                              |
| ------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private records remain private                    | Pass   | Private photo and web insurance stayed hidden from admin, editor, viewer, and outsider. Direct URLs 404 with no title.                                                |
| Sharing grants only explicit access               | Pass   | Viewer with a view grant saw only the shared lifecycle record. Editor with an edit grant saw the two shared identity records.                                         |
| Revocation blocks new access immediately          | Pass   | After web revoke, viewer web and Android totals were 0. Android owner sharing no longer listed the viewer grant. Editor grant remained.                               |
| Removed members cannot access protected documents | Pass   | Hosted authorization and document tests revoke the synthetic viewer membership and then deny list, download, and upload. Live UI membership removal was not repeated. |
| Inactive members cannot receive new grants        | Pass   | Grant to `QA 5C.3 loginless person` returned `42501`. Hosted test also refuses a loginless person and a removed member.                                               |
| Family Admin has no private-record override       | Pass   | Admin web and Android totals were 0. Search for `passport` returned no hidden title. Direct lifecycle URL 404. Download 403. Admin grant attempt `42501`.             |
| Cross-family access is denied                     | Pass   | Outsider Family B totals were 0 on web and Android. Family A titles did not appear. Direct Family A URLs 404. Downloads 403. Cross-family grant `42501`.              |
| MFA/AAL2 is enforced                              | Pass   | Password-only `/documents` redirected to authenticator confirmation. AAL1 download returned `403 {"error":"Confirm your authenticator to continue"}`.                 |
| Search, counts, and filters respect authorization | Pass   | Owner totals used visible records only. Viewer/admin/outsider counts stayed 0 when they had no visible records. Search never revealed hidden titles.                  |

Ordinary family member without a grant: after revoke, the viewer is an ordinary Family A member and saw no documents. Record manager: API transferred stewardship to the editor, the editor-as-manager could grant, then stewardship was restored to the owner. Editors with an edit grant could edit metadata and could not grant or revoke.

### Authorization matrix

Visible document access after this QA’s final revoke. “Grant” means steward grant/revoke controls.

| Identity                        | Private photo / insurance | Shared lifecycle passport | Historical versions | Edit metadata | Grant / revoke | Dashboard total |
| ------------------------------- | ------------------------- | ------------------------- | ------------------- | ------------- | -------------- | --------------- |
| Document owner                  | Yes                       | Yes                       | Yes                 | Yes           | Yes            | 6               |
| Record manager (owner restored) | Yes                       | Yes                       | Yes                 | Yes           | Yes            | 6               |
| Shared editor                   | No                        | Yes                       | Yes                 | Yes           | No             | 2               |
| Shared viewer, grant active     | No                        | Yes                       | Yes                 | No            | No             | 1               |
| Shared viewer, after revoke     | No                        | No                        | No                  | No            | No             | 0               |
| Family Admin, no grant          | No                        | No                        | No                  | No            | No             | 0               |
| Ordinary member, no grant       | No                        | No                        | No                  | No            | No             | 0               |
| Removed family member           | No                        | No                        | No                  | No            | No             | Hosted tests    |
| Member of another family        | No                        | No                        | No                  | No            | No             | 0               |
| Password-only / AAL1 session    | No                        | No                        | No                  | No            | No             | Locked          |

Legal-owner and manager pickers still list the loginless person. That is ownership metadata, not a grant. The grant picker excludes that person.

## Task 3 — Session and credential security

| Check                                                      | Result | Evidence                                                                                                                                                                  |
| ---------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-out clears temporary credentials                      | Pass   | Web sign-out redirected `/documents` to `/login?next=%2Fdocuments`. Android sign-out emptied SecureStore and removed `cache/pokkisham-vault`.                             |
| Expired or missing sessions cannot continue protected work | Pass   | After sign-out, PostgREST document reads failed. Missing, bogus, and previous tokens returned download 401. Web signed-out download `401 {"error":"Sign in first"}`.      |
| TOTP factor removal blocks protected operations            | Pass   | Hosted MFA test unenrolls a disposable factor; family rows then become invisible. Persistent QA authenticators were left enrolled. Settings unenroll UI was not walked.   |
| Upload tokens are not persisted                            | Pass   | Web upload response contained only version id/number. Android keeps tokens in memory (`document-secrets.ts`). SecureStore held only chunked Auth session keys.            |
| Signed URLs are not persisted                              | Pass   | Web downloads stayed same-origin `/api/documents/versions/<id>/file`. Android discarded the signed URL after writing a cache file named by version id.                    |
| Storage paths are not displayed                            | Pass   | Web HTML and Android UI dumps contained no object path, `object/sign`, `/storage/v1/`, or `upload/sign`. Clients cannot select `document_versions.object_path` (`42501`). |
| Service-role credentials never reach clients               | Pass   | Login HTML and signed-in document pages contained no `service_role`. `complete_document_version` and `pending_document_upload` are executable by `service_role` only.     |
| Failed and interrupted uploads stay inaccessible           | Pass   | Rejected versions 4 and 5 were not downloadable. Pending or rejected versions were never marked current.                                                                  |

Download responses used `Cache-Control: private, no-store, max-age=0` and `X-Content-Type-Options: nosniff`. CSP `connect-src 'self'` remains in place.

## Task 4 — Cross-platform consistency

| Check                            | Result | Evidence                                                                                                                                              |
| -------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document metadata                | Pass   | Android owner detail showed the web-edited title, description, tags, owners, manager, privacy, expiry, and renewal. Web then showed the Android edit. |
| Privacy status                   | Pass   | Lifecycle `Shared with selected members` on both. Web insurance stayed `Private`. Privacy selector matched the saved value.                           |
| Version history                  | Pass   | Both platforms listed Versions 1–3 available and Versions 4–5 rejected.                                                                               |
| Current version                  | Pass   | Both showed Version 3 current, `qa-5c3-v3.pdf`.                                                                                                       |
| Access grants                    | Pass   | Both showed editor edit and, before revoke, viewer view. After web revoke, Android owner sharing listed only the editor grant.                        |
| Expiry and renewal dates         | Pass   | Both showed `10 Jan 2027` and `1 Jan 2027`. Version effective dates stayed labelled as version dates.                                                 |
| Error messages                   | Pass   | Hidden records used generic not-found / not-allowed copy. AAL1 used “Confirm your authenticator to continue”. Signed-out used “Sign in first”.        |
| Loading and empty states         | Pass   | Viewer, admin, and outsider empty dashboards showed zero totals and “No documents yet” / “No documents match these filters.”                          |
| Refresh after the other platform | Pass   | Android showed web create, web metadata, and web revoke after reload. Web showed the Android description edit after reload.                           |

Error copy differs slightly by surface (`Page not found` on web versus generic mobile unavailability), but neither surface revealed hidden titles or Storage details.

## Task 5 — Database and migration review

No migration file was edited. Nothing was pushed during this QA.

`npm run db:status -- --target development` listed 12 migrations, local and remote identical, ending with `20261223100000`.

| Version          | Purpose                                 |
| ---------------- | --------------------------------------- |
| `20261218120000` | Identity and families                   |
| `20261218120100` | Access control                          |
| `20261218120200` | Workspace RPCs                          |
| `20261219090000` | Owner-link confirmation                 |
| `20261220090000` | Document storage                        |
| `20261220100000` | Document upload completion              |
| `20261220110000` | Login deletion memberships              |
| `20261220120000` | Record authorization                    |
| `20261221090000` | Mandatory MFA                           |
| `20261221094500` | Upload finish preflight                 |
| `20261222100000` | Document metadata                       |
| `20261223100000` | Grants only to currently active members |

### Active-membership grant restriction

`20261223100000_grant_active_membership.sql` is additive. Hosted development currently has:

- leftover active grants to inactive members: **0**
- trigger `record_access_grants_grantee_active`: present
- function `private.check_grant_grantee_active`: present
- `grant_record_access` execute: `authenticated` only

The RPC still requires a protected session, steward rights, shared privacy, same-family membership, and now a current active membership. The trigger repeats the active-membership check on insert or update of an active grant.

### RLS, RPC, audit, reproducibility

| Check                         | Result | Evidence                                                                                                                  |
| ----------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| Documents / owners / versions | Pass   | Read policies plus restrictive “Require a protected session” for `authenticated`.                                         |
| Grant reads                   | Pass   | Stewards read grants on their records. Grantees read their own grants. MFA restrictive policy present.                    |
| Storage                       | Pass   | `documents` bucket `public=false`. Storage object policies: **0**.                                                        |
| Column privilege              | Pass   | `object_path` SELECT grants to `anon`/`authenticated`: **0**.                                                             |
| Completion RPCs               | Pass   | `complete_document_version` and `pending_document_upload` are not executable by `anon` or `authenticated`.                |
| Audit                         | Pass   | Lifecycle audit events omitted titles, filenames, and storage paths.                                                      |
| Existing inactive grants      | Pass   | Cleanup left 0 active grants whose grantee lacks an active membership.                                                    |
| Schema match                  | Pass   | Hosted test `matches the repository migrations exactly` passed.                                                           |
| Version integrity             | Pass   | Non-available versions marked current: **0**. Current hosted counts: 32 available, 13 pending (all expired), 42 rejected. |

## Task 6 — Regression

| Command               | Result                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`       | Pass. Prettier, ESLint, typecheck, **337** unit tests, **35** files.                                                                   |
| `npm run test:hosted` | Pass. Development only. **44** tests, **4** files, about 193s. Includes schema match, MFA, document storage, and hosted authorization. |

No test was skipped or weakened.

## Web results

Signed-in walkthrough after password + TOTP.

| Check                      | Result | Evidence                                                                                                                                     |
| -------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Password-only gate         | Pass   | `/documents` redirected to authenticator confirmation.                                                                                       |
| Owner lifecycle            | Pass   | Create, upload, metadata, versions, current-version switch, sharing, and historical download succeeded.                                      |
| Viewer before/after revoke | Pass   | With a grant: shared record only, no edit/share/upload. After revoke: total 0, URL 404, downloads 403.                                       |
| Editor                     | Pass   | Total 2. Edit and version controls present. Sharing controls absent.                                                                         |
| Family Admin               | Pass   | Total 0. Hidden URLs 404. Download 403. Add document remained available.                                                                     |
| Outsider                   | Pass   | Family B workspace. Total 0. Owner/manager filters listed only the outsider. Family A URLs 404.                                              |
| Search and counts          | Pass   | Hidden titles never appeared. Dashboard counts stayed unfiltered.                                                                            |
| Sign-out                   | Pass   | Protected pages redirected to login.                                                                                                         |
| Native file picker         | Note   | Browser file-input injection was unavailable. Upload was exercised by posting a synthetic `File` to the same-origin `/api/documents/upload`. |

## Android results

Emulator `Medium_Phone_API_36.1`, debug app `com.anonymous.pokkisham`, hosted development.

| Check                   | Result | Evidence                                                                                                                                |
| ----------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Owner dashboard         | Pass   | Total 6 after the web insurance create. Recent list included both 5C.3 records.                                                         |
| Owner detail            | Pass   | Web-edited metadata, Version 3 current, rejected versions without download, no Storage path or signed URL.                              |
| Historical download     | Pass   | Version 1 downloaded to a cache file named by version id. Bytes were a 28 B PDF.                                                        |
| Metadata edit           | Pass   | Description save returned to detail and later appeared on web.                                                                          |
| Sharing                 | Pass   | Editor and viewer grants visible. Grant picker listed QA admin, editor, and viewer only. Loginless person absent from the grant picker. |
| Search empty state      | Pass   | `zzzz-no-such-5c3` showed `No documents match these filters.`                                                                           |
| Viewer after web revoke | Pass   | Total 0. Lifecycle, photo, and older passport titles absent. Add document hidden.                                                       |
| Editor                  | Pass   | Total 2. Shared records only. Edit details present. Sharing absent. Android description visible.                                        |
| Family Admin            | Pass   | Total 0. Search `passport` matched nothing. Add document available.                                                                     |
| Outsider                | Pass   | Total 0. Search `passport` matched nothing. Family A titles absent.                                                                     |
| Cache wipe              | Pass   | After sign-out, `cache/pokkisham-vault` was absent and SecureStore was empty.                                                           |

## Security findings

No authorization or credential-handling failure was found in this QA.

Confirmed:

- Private records stay hidden from Family Admin, ungranted members, and the other family.
- Sharing is explicit. Revocation hides the record and blocks new downloads immediately.
- Inactive and loginless people cannot receive new grants.
- MFA/AAL2 is required for vault reads and writes.
- Clients never receive Storage paths, upload tokens, signed URLs, or service-role credentials.
- Historical available versions remain intact and downloadable only while the caller is authorized.
- Rejected versions are not current and are not downloadable.

Documented remaining limits, unchanged from earlier vault phases:

- A signed download URL issued before revoke remains valid until its 60-second expiry.
- There is still no cleanup job for expired pending versions or orphan Storage objects.

## Outstanding issues

1. **iOS native vault is unverified.** See iOS limitations below.
2. **Settings UI TOTP unenroll was not walked** on a persistent QA account. Hosted MFA coverage used a disposable factor instead.
3. **Live removed-member UI walkthrough was not repeated.** Hosted tests remove the synthetic viewer membership and confirm immediate cutoff.
4. **Expired pending versions remain.** Hosted development currently has 13 expired pending rows. They are not current and not downloadable. Cleanup is still unimplemented.
5. **A signed URL issued before revoke lasts until 60-second expiry.** New links are refused immediately.
6. **Development hydration overlay** appeared earlier in this QA on the web version-upload form (`version-upload.tsx`) and field labels. Authorization was unaffected. The overlay was not blocking the later owner detail checks.
7. **HEIC/HEIF preview remains download-only** when the OS cannot preview it.
8. **Overview still shows sample financial data.** Documents dashboards use live visible records.
9. **Backup/restore is still not approved.** Real family documents must wait.
10. **Synthetic QA logins and documents remain on hosted development.**
11. **`APP_MODULES` still lists Documents as milestone 6.**
12. **Reminders remain unimplemented.** Document expiry and renewal dates stay available for a future Phase 5D.

## iOS limitations

**Not run. iOS testing did not pass.**

`/Applications/Xcode.app` is missing. `xcrun simctl` exits 72: `unable to find utility "simctl", not a developer tool or in PATH`.

Not claimed as iOS-tested:

- Sign-in, TOTP gate, listing, search, create, edit, sharing, grant, or revoke
- Files, Photos, camera, PDF/image preview, or cache wipe
- HEIC/HEIF pick, upload, download, or preview
- Keychain session storage and sign-out wipe
- `ph:` photo URIs and iOS Files sharing (Files sharing stays off in `app.json`)
- Interrupted upload cleanup on iOS

Compatibility risks that remain until an iOS simulator or device pass:

- Photo-library and camera permission copy is present, but native iOS pickers were not exercised.
- HEIC from the iOS camera may be stored as HEIC or converted JPEG depending on OS settings. Magic-byte checks allow both; preview may be download-only.
- Download cache wipe and SecureStore/Keychain clearing were verified on Android only.
- Metro iOS bundle export from earlier phases is not runtime testing.

## Conditions for PASS WITH CONDITIONS

- Do not treat iOS as tested until Xcode/`simctl` are available and the synthetic walkthrough is repeated.
- Do not enter real family documents until backup/restore is approved.
- Keep the 60-second signed-URL expiry and the missing pending-object cleanup as known operational limits.
- Do not begin Phase 5D in this QA.
- Do not deploy production.

Stop after QA.
