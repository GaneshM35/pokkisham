# Phase 5C.2 implementation review

**Mobile document management and sharing.** Metadata edit, version history, renewal, steward sharing, and the web privacy-selector refresh.

Development only. Production was not contacted. Synthetic data only. No real family documents. No paid services. Existing deployed migrations were not modified. No production deployment. Backup architecture was not changed. Reminders were not implemented. Phase 5D was not started.

Date: 21 December 2026.

## Verdict

**Implemented for Android development testing, with conditions.**

The sharing RPC now refuses grants to people without a current active membership. The Android debug app completed a signed-in synthetic walkthrough of edit, renewal, historical download, grant, and revoke against hosted development. `npm run check` passed. Hosted development tests passed after the new migration was deployed. iOS simulator testing could not run on this machine because Xcode and `simctl` are not installed.

## Scope and boundaries

| Item        | Result                                                                   |
| ----------- | ------------------------------------------------------------------------ |
| Environment | Local Android debug app and local web app against hosted **development** |
| Data        | Synthetic QA accounts and synthetic PDF/PNG bytes only                   |
| Production  | Not contacted. No production deploy.                                     |
| Migrations  | One additive migration. Previously deployed files were left unchanged.   |
| Reminders   | Not implemented. Document expiry and renewal dates remain available.     |
| Phase 5D    | Not started.                                                             |

The Supabase CLI still labels the existing project “production”. That is the project’s default branch name. The configured target for this work is development.

## Migration details

`backend/supabase/migrations/20261223100000_grant_active_membership.sql` is additive.

It does four things:

1. Revokes leftover active grants whose grantee has no active membership in the grant’s family. Rows are marked `revoked_at`. They are not deleted. Audit rows stay.
2. Adds trigger `record_access_grants_grantee_active` on insert or update of `family_id`, `grantee_member_id`, or `revoked_at`. An active grant is refused unless the grantee currently has an active membership in that family.
3. Replaces `grant_record_access` so the RPC itself requires that active membership, in addition to the existing same-family `family_members` check.
4. Re-grants execute on `grant_record_access` to `authenticated` only.

Previously deployed migrations were not edited.

`npm run db:status -- --target development` lists `20261223100000` on both local and remote.

## RPC authorization changes

`grant_record_access` still:

- Calls `private.require_protected_session()`, so AAL2 / verified TOTP remains required.
- Allows only a record steward.
- Requires privacy `shared`.
- Refuses a self-grant.
- Refuses a person from another family.
- Writes identifier-only audit metadata.

The new check is inside the RPC. Mobile and web picker filtering is convenience only.

Unchanged behaviour:

- Editors cannot grant, revoke, or widen access.
- Family Admin has no automatic private-document access.
- `revoke_record_access` remains steward-only and AAL2-protected.
- Removing a member still revokes that person’s grants, so a later rejoin does not restore them.
- Historical audit records stay.

A person without a login has a `family_members` row and no active membership, so they cannot receive a new grant.

## Mobile screens implemented

Documents stack now has home, create, detail, edit, and sharing.

### Metadata

`DocumentEdit` reuses `update_document` and `set_document_metadata`.

- Title and category save through `update_document`.
- Description, tags, expiry, and renewal save through `set_document_metadata`.
- Owners, record manager, and privacy are displayed. They are not edited on this screen.
- Copy states that expiry and renewal are document dates. Version `effective_to` stays a version field.
- Empty title and renewal-after-expiry show field errors.
- Successful saves return to detail, which reloads from the server.
- A caller who cannot edit sees a refusal and no form.

### Versions and renewal

Detail now shows version history: number, current marker, status, label, size, and upload date from `completed_at` or `created_at`. Version effective dates are labelled as version dates.

- Historical available versions can be downloaded through the existing `document-url` path.
- Editors can upload a new version with label, effective dates, and make-current.
- Renewal is a new version. Previous files stay. Nothing is overwritten.
- A matching filename and size asks for confirmation before a second version starts.
- The in-flight lock still refuses a second upload for the same document.
- Interrupted uploads still call `finish` and clear temporary credentials.
- Progress is shown while a version upload is running.

### Sharing

`DocumentShare` is steward-only. It reuses `set_document_privacy`, `grant_record_access`, `revoke_record_access`, `set_document_owners`, `set_document_manager`, and `archive_document`.

- Privacy can be changed. The form reloads from the server after save.
- Current grants show grantee, view/edit, Active, grantor, and granted date.
- The recipient picker lists only active members of the current family, excluding the caller.
- Grants apply only while privacy is shared.
- Revoke asks for confirmation, then reloads.
- Copy states that Family Admin does not receive private-document access.
- Editors and viewers do not see the Sharing button.

## Sharing security

The database is the authority.

- New grants require a currently active same-family membership.
- Removed members and people without a login are rejected even if a client sends their member id.
- Cross-family member ids are rejected.
- MFA / AAL2 is enforced on grant and revoke.
- Non-stewards, including editors with an edit grant, are rejected.
- After revoke, the next list and detail load hide the document from the former grantee.

Mobile picker filtering does not replace those checks.

## Version management

Uploads still go through `document-upload` and `begin_document_version`. Each successful upload inserts a new numbered version. `x-upsert` remains false.

`set_current_document_version` can make an available historical version current. The Android walkthrough uploaded Version 3 as the current file. Versions 1 and 2 stayed available and downloadable.

Document expiry stayed `10 Jan 2027` after the renewal upload. Version effective dates `1 Jan 2027` to `31 Dec 2027` did not become document expiry.

## Web consistency fix

Phase 5B left the privacy selector on an uncontrolled `defaultValue`. After a successful save, the page badge could update while the selector still showed the previous value.

`PrivacyForm` now remounts the select with `key={privacy}` from the refreshed server value. Manager and owner fields use the same remount pattern. Authorization semantics are unchanged.

The web share picker now lists only active members, excluding the caller. Grant rows show grantor and Active.

## Files changed

Added:

- `backend/supabase/migrations/20261223100000_grant_active_membership.sql`
- `apps/mobile/src/document-share.ts`
- `apps/mobile/src/document-share.test.ts`
- `apps/mobile/src/document-access.test.ts`
- `apps/mobile/src/document-consistency.test.ts`
- `apps/mobile/src/screens/DocumentEditScreen.tsx`
- `apps/mobile/src/screens/DocumentShareScreen.tsx`
- `docs/phase-5c2-implementation-review.md`

Updated:

- `apps/mobile/src/actions.ts`
- `apps/mobile/src/document-data.ts`
- `apps/mobile/src/document-native.ts`
- `apps/mobile/src/document-upload.ts`
- `apps/mobile/src/document-upload.test.ts`
- `apps/mobile/src/document-download.test.ts`
- `apps/mobile/src/navigation.tsx`
- `apps/mobile/src/screens/DocumentDetailScreen.tsx`
- `apps/web/src/app/(app)/documents/[id]/page.tsx`
- `apps/web/src/components/documents/share-forms.tsx`
- `apps/web/src/lib/document-data.ts`
- `backend/database/tests/record-authorization.test.ts`
- `backend/database/hosted/authorization.test.ts`
- `backend/database/hosted/documents.test.ts`
- `packages/validation/src/documents.test.ts`

Unchanged on purpose:

- All previously deployed migrations
- `document-upload` and `document-url` Edge Functions
- Storage bucket privacy and the absence of client Storage policies
- Reminder schema and scheduled jobs

## Automated and hosted test results

`npm run check` passed:

- Prettier
- ESLint, including the web lint
- Workspace typecheck
- Vitest: **337** tests, **35** files

`npm run bundle:check -w @pokkisham/mobile` exported Android and iOS Metro bundles. That proves the JavaScript bundle, not native iOS runtime behaviour.

Hosted tests ran only after `20261223100000` was deployed to development:

```text
npm run test:hosted
Test Files  4 passed (4)
Tests  44 passed (44)
```

Coverage added or reused for this phase:

| Area                     | Coverage                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| Active same-family grant | Local and hosted: steward grant to an active member succeeds                                     |
| Inactive membership      | Local and hosted: a same-family person with no active membership is rejected                     |
| Removed member           | Local and hosted: after membership revoke, a new grant is rejected                               |
| Cross-family             | Local and hosted: an outsider member id is rejected                                              |
| Editor / non-steward     | Local and hosted: editor, viewer, Family Admin, and outsider cannot grant                        |
| MFA / AAL2               | Local and hosted: password-only grant, revoke, and metadata writes fail                          |
| Revocation               | Local and hosted: steward revoke remains functional                                              |
| Metadata authorization   | Local metadata tests; hosted viewers, admins, and AAL1 writes refused                            |
| Metadata validation      | Shared Zod tests; Android empty title and renewal-after-expiry                                   |
| Version history          | Local document tests; hosted renewal keeps Version 1 downloadable                                |
| Duplicate upload         | Mobile unit test refuses a second in-flight upload for the same document                         |
| Historical download      | Mobile unit test downloads by version id and discards the signed URL                             |
| Sharing and revocation   | Local grant/revoke tests; Android grant then revoke                                              |
| Web/mobile consistency   | Helper agreement tests; web dashboard showed the mobile-edited title, tags, dates, and Version 3 |

The first hosted run after deploy failed one assertion: after an earlier owners change, the editor was also a legal owner, so revoking the edit grant did not hide the document. That is correct authorization. The test now asserts that the grant row is revoked. The suite then passed 44/44.

## Android testing results

Environment: local Android debug app on emulator `Medium_Phone_API_36.1`, hosted **development**, synthetic QA accounts and synthetic files only. Passwords and TOTP secrets are not recorded here.

| Check                        | Result | Evidence                                                                                                                                  |
| ---------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Owner session                | Pass   | Owner reached Documents after password and TOTP.                                                                                          |
| Detail metadata              | Pass   | Owners, manager, privacy, expiry, and renewal rendered. No Storage path, token, or signed URL appeared in the UI dump.                    |
| Empty title                  | Pass   | Saving a blank title showed “Give the document a title”.                                                                                  |
| Title save                   | Pass   | Title became `QA synthetic passport a5364501 edited 5c2` and detail reloaded.                                                             |
| Renewal after expiry         | Pass   | Renewal `2027-02-01` with expiry `2027-01-01` showed “Renewal must be on or before the expiry date”.                                      |
| Metadata save                | Pass   | Description, tags, expiry, and renewal saved and reappeared on detail.                                                                    |
| Version history              | Pass   | Versions 1 and 2 showed numbers, status, size, and upload dates.                                                                          |
| Historical download          | Pass   | Version 1 downloaded to a cache file named by version id, 48 B. The older stub PDF was rejected by the OS viewer.                         |
| New version / renewal        | Pass   | `qa-5c2-renewal.pdf` uploaded as Version 3 · current, label `5C2 renewal`. Versions 1 and 2 remained downloadable.                        |
| Document dates stay separate | Pass   | After Version 3, expiry stayed 10 Jan 2027 and renewal stayed 1 Jan 2027. Version effective dates were shown on the version row.          |
| Share picker                 | Pass   | Picker listed QA admin, QA editor, and QA viewer. The owner was excluded.                                                                 |
| Grant                        | Pass   | Viewer grant appeared as `QA viewer · view · Active`, granted by QA Owner.                                                                |
| Viewer access                | Pass   | Viewer saw only the shared passport. Edit and Sharing were hidden. Historical downloads were available. Upload and Make current were not. |
| Revoke                       | Pass   | After confirmation, the viewer grant disappeared. Viewer dashboard total became 0 and the passport title was absent.                      |
| Editor limits                | Pass   | Editor saw Edit details and no Sharing button.                                                                                            |
| Admin isolation              | Pass   | Family Admin dashboard total was 0. Passport and private photo titles were absent. Add document remained available.                       |
| Family Admin private access  | Pass   | Sharing copy states that Family Admin does not receive private-document access. Admin could not see the private photo.                    |

## iOS limitations

**Not run.** `xcrun simctl` is unavailable and `/Applications/Xcode.app` is not installed. The iOS Metro bundle export succeeded. That is not iOS device or simulator testing.

Not claimed as iOS-tested:

- Metadata edit, version upload, historical download, grant, or revoke
- Files, Photos, camera, preview, or cache wipe
- HEIC/HEIF pick, upload, or download

## Remaining risks

1. **iOS native vault is unverified.** Install Xcode and repeat the synthetic walkthrough on the iOS simulator before treating iOS as tested.
2. **Live network interruption was not walked on the emulator.** Unit tests still cover interrupted uploads and credential cleanup.
3. **Duplicate-file confirmation was not tapped on the emulator.** The in-flight lock is covered by unit tests. A later device pass should pick the same filename and size twice.
4. **PDF preview depends on the OS viewer.** Version 1 is an older 48 B stub and cannot be previewed. The download itself succeeded.
5. **A signed download URL already issued remains valid until it expires.** Revocation stops new links immediately.
6. **Reminders are still unimplemented.** There is no reminder schema or scheduling job. Document `expires_on` and `renewal_on` remain available for a future Phase 5D.
7. **Backup/restore is still not approved.** Real family documents must wait.
8. **Synthetic QA documents created or edited in this walkthrough remain on hosted development.** The viewer grant from this walkthrough was revoked. The editor grant from earlier QA remains.
9. **`APP_MODULES` still lists Documents as milestone 6.** Mobile availability was unlocked in navigation only.

Stop after Phase 5C.2.
