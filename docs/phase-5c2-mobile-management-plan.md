# Phase 5C.2 mobile document management and sharing plan

**Read-only assessment.** No mobile UI, web fix, migration, Edge Function, hosted project, or configuration was changed for this plan.

Development only. Production was not contacted. Synthetic data only. No real family documents. No paid services. Existing deployed migrations must stay unchanged. CSP and security policies must stay as they are. Insurance and investment modules stay locked. Phase 5D was not started. The backup architecture was not touched. The working Android debug build was not modified.

Phase 5C.1 delivered the initial mobile vault. This document assesses metadata editing, version management, sharing, a future reminder design, web/mobile consistency, security, and testing. Implementation waits for review.

Date: 21 December 2026.

## 1. Existing functionality

### Mobile after Phase 5C.1

Documents is a primary tab. The stack currently has home, create, and detail.

| Area           | What the app already does                                                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gate           | Family UI, including Documents, requires a verified TOTP / AAL2 session.                                                                                                                                    |
| Dashboard      | Totals, missing-file count, category breakdown, recent documents, and 30-day expiry/renewal windows over RLS-visible rows. Dashboard copy already states that those windows use document dates.             |
| Listing        | Title search, category chips, sort by newest/title/category/expiry, privacy badges, missing-file badge.                                                                                                     |
| Detail         | Title, category, privacy, description, tags, current legal owners, record manager, expiry, renewal, current-file preview/download.                                                                          |
| Create         | Title, category, privacy, owners, description, tags, `YYYY-MM-DD` expiry and renewal, optional first file. `create_document` then `set_document_metadata`.                                                  |
| Upload         | Files, Photos, Camera. Magic-byte and 20 MB checks. Direct `document-upload` with the user JWT. Duplicate in-flight lock per document. Interrupted PUT still calls `finish`. Path and token stay in memory. |
| Download       | Direct `document-url`. Signed URL is fetched immediately into cache and discarded. JPEG/PNG preview. PDF native preview when the OS can open it. HEIC/HEIF download-only when preview is unavailable.       |
| Hidden records | Missing detail uses generic “This document is not available.” Unauthorized download uses `Not allowed`.                                                                                                     |

Steward and edit helpers already exist in `apps/mobile/src/document-access.ts`. Detail loads versions and the caller’s grant so `canEdit` can be computed. Those rows are not shown as history or sharing UI.

Last recorded automation: `npm run check` passed with 326 tests / 32 files. Android emulator walkthrough used synthetic development data. iOS simulator testing remains pending because Xcode and `simctl` are unavailable.

### Backend already live on development

No new document RPC is required for the 5C.2 screens.

| Capability                                         | Existing authority                                                                                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Title and category                                 | `update_document`. Protected session and `can_edit_document`.                                                                                   |
| Description, tags, expiry, renewal                 | `set_document_metadata`. Protected session and `can_edit_document`. Archived documents refused.                                                 |
| New file version                                   | `document-upload` → `begin_document_version`. Always inserts a new numbered version. `x-upsert: false`.                                         |
| Make an available version current                  | `set_current_document_version`. Edit rights. Audited.                                                                                           |
| Download any available version the caller can view | `authorize_document_download` via `document-url`. Audits `document.downloaded`.                                                                 |
| Privacy, owners, manager, archive                  | `set_document_privacy`, `set_document_owners`, `set_document_manager`, `archive_document`. Steward rules. Archive also needs `delete`.          |
| Grant and revoke                                   | `grant_record_access`, `revoke_record_access`. Steward only. Grant requires privacy `shared`. No self-grant. Same-family person.                |
| Reads                                              | RLS on `documents`, `document_owners` (current rows only), `document_versions`, `record_access_grants`. Restrictive protected-session policies. |

`set_document_metadata` writes description, tags, `expires_on`, and `renewal_on` only. Title and category stay on `update_document`, matching the web edit page. Both writes require verified TOTP/AAL2. AAL1 metadata writes already fail in local tests. Clients still cannot write document tables directly.

Version `effective_from` / `effective_to` remain version fields. Document `expires_on` / `renewal_on` remain document fields. Metadata tests already prove that a version `effective_to` does not become document expiry.

### Web vault already implemented

The web app already has edit, version history, previous-version download, new-version upload with label and effective dates, make current, steward privacy, sharing, owners, manager, and archive. Hosted Phase 5B QA passed those flows with synthetic data. Mobile 5C.2 should reuse the same RPCs, validation schemas, and authorization outcomes.

## 2. Missing functionality

### Metadata management

| Item                                    | Current mobile state                                         | Required for 5C.2                                                                       |
| --------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Edit title                              | Displayed. Create only.                                      | `DocumentEdit` calling `update_document`.                                               |
| Edit description, tags, expiry, renewal | Displayed. Create only.                                      | Same screen calling `set_document_metadata`.                                            |
| Edit category                           | Displayed.                                                   | `update_document` with the shared category list.                                        |
| Legal owners                            | Displayed from current owner rows.                           | Keep display. Steward change of owners is a separate steward action.                    |
| Record manager                          | Displayed.                                                   | Keep display. Steward change of manager is a separate steward action.                   |
| Privacy status                          | Displayed as a badge and detail row.                         | Keep display. Steward privacy change belongs with sharing.                              |
| Edit affordance                         | Absent.                                                      | Show Edit only when UI helpers say the caller can edit. Database remains the authority. |
| Archived documents                      | Steward can still open an archived record if RLS returns it. | Hide edit. Metadata writes already fail after archive.                                  |

Editing requires `edit` permission plus the usual record rules: steward, family-privacy editor, or shared edit grant. Viewers, ungranted members, Family Admin without record access, and AAL1 sessions must fail closed.

### Version management

| Item                             | Current mobile state                                                                                                                   | Required for 5C.2                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Version history                  | Versions are loaded and unused except to find the current file.                                                                        | Show available versions, and the uploader’s own pending/rejected rows.                       |
| Version numbers and upload dates | Current version number is shown. History dates are not.                                                                                | Show number, label, size, status, and `completed_at` or `created_at`.                        |
| Historical downloads             | `downloadDocumentVersion` already accepts any version id.                                                                              | Add a download/preview action on each available historical row.                              |
| New version upload               | First-file upload only. `uploadDocumentFile` hardcodes `label: null`, `effectiveFrom: null`, `effectiveTo: null`, `makeCurrent: true`. | Reuse the 5C.1 upload path and pass label, effective dates, and make-current.                |
| Renewal                          | Dashboard shows `renewal_on`. Uploading a replacement file is missing.                                                                 | Renewal is a new version plus optional later metadata date edits. Previous files stay.       |
| Preserve previous versions       | Backend already forbids overwrite and keeps finished versions.                                                                         | UI must never offer replace-in-place.                                                        |
| Accidental duplicates            | In-flight lock exists. A second completed upload becomes a new version.                                                                | Keep the lock. Confirm before starting a second version. Disable the button while uploading. |
| Interrupted uploads              | Helper already calls `finish` and clears credentials.                                                                                  | Keep that path for new versions. Surface the pending-cap message.                            |

Clients may select version metadata except `object_path` and upload deadlines. Mobile detail currently omits `effective_from`, `effective_to`, and `completed_at`; those columns are already granted.

### Sharing and access management

| Item                        | Current mobile state                                                                                                             | Required for 5C.2                                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Private / shared visibility | Privacy is displayed and chosen at create.                                                                                       | Steward privacy control using controlled values.                                                                                               |
| List grants                 | Grants are loaded without `id` and used only for the caller’s edit grant. Stewards can read all current grants on their records. | Steward list of active grants.                                                                                                                 |
| Grant                       | Missing.                                                                                                                         | `grant_record_access` when privacy is `shared`.                                                                                                |
| Revoke                      | Missing.                                                                                                                         | `revoke_record_access` with confirmation.                                                                                                      |
| Who granted access          | `granted_by_user_id` is stored and selectable. Neither web nor mobile shows it.                                                  | Map the user id to a family display name.                                                                                                      |
| Removed members             | Membership end already revokes that person’s grants.                                                                             | Reload after family changes. Hide removed people from the grant picker.                                                                        |
| Expired or revoked access   | Grants have no expiry column. Revoked grants are filtered with `revoked_at is null`.                                             | Treat revoked grants, ended memberships, privacy changes, and archive as immediate loss of new access. Document expiry does not revoke access. |
| Immediate authorization     | Next RLS query and next `document-url` call re-check access.                                                                     | After revoke, reload list/detail and refuse a new download.                                                                                    |

Stewardship UI also needs privacy, owners, manager, and archive so mobile matches the web steward panel. Editors must not see those controls.

### Reminders

Reminders are not implemented. There is no `reminders` table in migrations. `backend/scheduled-jobs/README.md` is still a Milestone 7 placeholder. Dashboard 30-day windows are display only. Phase 5C.2 should leave reminders unimplemented.

## 3. Required backend changes, if any

**None for the 5C.2 mobile screens**, provided the app reuses existing RPCs, RLS reads, and Edge Functions.

Client work that stays inside current grants:

- Select version `effective_from`, `effective_to`, `completed_at`.
- Select grant `id`, `granted_by_user_id`, `created_at`, `access_level`, `grantee_member_id`.
- Select `family_members.linked_user_id` so a grantor user id can be shown as a family name. `user_profiles` remains private to its owner.
- Pass label, effective dates, and `makeCurrent` through the existing upload start body.
- Keep date entry as `YYYY-MM-DD` text, matching current mobile create. A native date-picker package would be a new dependency and is outside this assessment’s install boundary.

Later backend work, **not in this phase**, because it needs a migration or a scheduled job:

| Gap                                                                                                                                   | Why it is later                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `grant_record_access` checks that the grantee is a `family_members` row in the same family. It does not require an active membership. | A crafted client could grant to a removed person. Removal already revokes existing grants, so the residual risk is a later re-grant that could become usable if that person rejoins. Mobile UI should offer only people with an active membership. Closing the RPC check needs a migration. |
| Grants have no expiry timestamp.                                                                                                      | Time-limited shares need schema.                                                                                                                                                                                                                                                            |
| Reminders, notifications, `pg_cron`                                                                                                   | Schema and Milestone 7 jobs do not exist.                                                                                                                                                                                                                                                   |
| Orphan Storage cleanup                                                                                                                | Already documented. Interrupted uploads can leave unusable objects.                                                                                                                                                                                                                         |
| Web stale `PrivacyForm` / `ManagerForm` / `OwnersForm` uncontrolled fields                                                            | Web UI follow-up from Phase 5B/5C. Mobile must use controlled values so the same stale state does not appear.                                                                                                                                                                               |

Do not add overwrite, client Storage policies, or a mobile-only authorization path.

## 4. Mobile screen and component design

Keep the existing Documents stack. Add routes rather than overloading detail.

| Screen             | Purpose                                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DocumentsHome`    | Existing dashboard and list. Optional later filters for privacy, owner, manager, missing file, and archived can wait if 5C.2 stays focused on management; they remain a consistency gap. |
| `DocumentDetail`   | Existing fields plus version history, Edit when `canEdit`, Share when steward, archived badge. Reload on focus.                                                                          |
| `DocumentEdit`     | Title/category form and metadata form. Same split as web `/documents/[id]/edit`. Controlled inputs. Shared Zod schemas.                                                                  |
| `DocumentVersions` | May be a detail section. History rows, historical download/preview, make current, new-version upload.                                                                                    |
| `DocumentShare`    | Steward-only. Privacy, grant list, grant form, revoke, owners, manager, archive. Hidden unless the loaded record says the caller is a steward.                                           |

### Detail

Keep the current details card. Add:

- Archived badge when `archived_at` is set.
- Edit button for editors.
- Share / manage button for stewards of non-archived records.
- Version history under the current file.
- Generic missing copy if a later reload returns no row after revocation.

Pending owner-link confirmation still withholds owner steward UI. `ownerAccessPending` is already loaded.

### Edit

Reuse `updateDocumentSchema` and `updateDocumentMetadataSchema`.

- Title, required, max 120.
- Category picker.
- Description, max 2000.
- Comma-separated tags, max 12, unique ignoring case.
- Expiry and renewal as `YYYY-MM-DD`. Renewal must be on or before expiry.
- Copy stating that these dates are document dates. Version effective dates are edited on the version form.
- Saving metadata always sends the full replacement set, because `set_document_metadata` replaces description, tags, and both dates.

After save, pop back to detail and reload. Do not keep a local copy that can drift from the server.

Viewers who open the route by hand should see a refusal and no form. The RPC still denies the write.

### Versions and renewal

Each available row:

- `Version N` and `current` when it matches `current_version_id`
- Label, filename, size, status
- Upload date from `completed_at`, falling back to `created_at`
- Effective from / to when present, labelled as version dates
- Download / preview through the existing helper
- Make current when the caller can edit and the row is available and not current

New version form, editors only, hidden when archived:

- Existing Files / Photos / Camera picker
- Optional label, max 80 after server clean
- Optional effective from / to
- Make current, default on, matching web and `begin_document_version`
- Copy: a new upload adds a version; earlier files stay; document expiry is edited separately
- Confirm if the picked filename and size match the current version
- Progress, cancel, interrupted-upload message, pending-cap message
- No overwrite control

The uploader may see their own pending or rejected rows. Other viewers see available versions only, matching version RLS.

Renewal workflow:

1. Optionally set or update document `renewal_on` / `expires_on` on the edit screen.
2. Upload the replacement file as a new version, usually with make current on.
3. Leave every previous available version downloadable.
4. If the new file should be kept without becoming current, upload with make current off, then use make current later.

### Sharing

Show this screen only for stewards.

- Privacy picker bound to the loaded privacy value. After save, reload from the server.
- If privacy is not `shared`, hide the grant form and explain that selected-member grants apply only to shared documents.
- Grant list: grantee name, view/edit, granted-by name, granted date, revoke.
- Grantor display: match `granted_by_user_id` to `family_members.linked_user_id`. If the grantor is no longer resolvable, show “A family member”.
- Grant picker: people with an active membership in this family, excluding the caller. Exclude people with no login only if the product later requires a usable share; legal owners without logins already exist, so the safer 5C.2 rule is active membership.
- Access level view or edit.
- Confirm revoke, privacy change, owner change, manager change, and archive.
- After any of those actions, reload detail. If the caller lost stewardship or view access, leave the screen with generic unavailable copy.

Grantees may read their own grant through RLS. They must not receive grant-management UI.

### Loading, empty, and error states

Reuse 5C.1 patterns: spinner on first load, pull-to-refresh or focus reload, generic load failure, unavailable record, field errors from Zod, `userFacingDatabaseError` for RPCs, and Edge Function mapping for 401, MFA 403, and `Not allowed`. Keep secrets out of alerts and logs.

## 5. Authorization matrix

All rows assume an active membership and a protected AAL2 session. UI hiding is convenience. Postgres decides.

| Action                                     | Manager                | Confirmed legal owner  | Editor / edit grant | Viewer / view grant | Family Admin with no record access             |
| ------------------------------------------ | ---------------------- | ---------------------- | ------------------- | ------------------- | ---------------------------------------------- |
| See private document                       | Yes                    | Yes                    | No                  | No                  | No                                             |
| See family document                        | If `view`              | If `view`              | If `view`           | If `view`           | If `view`                                      |
| See admin_only document                    | Yes                    | Yes                    | No                  | No                  | Yes, only with `view` and `manage_family`      |
| See shared document                        | Yes                    | Yes                    | If granted          | If granted          | Only if granted or otherwise allowed           |
| Display owners, manager, privacy, metadata | If they can view       | If they can view       | If they can view    | If they can view    | No, unless they can view                       |
| Edit title, category, metadata             | If `can_edit_document` | If `can_edit_document` | If edit rights      | No                  | No, unless they independently have edit rights |
| Upload a new version or make current       | If `can_edit_document` | If `can_edit_document` | If edit rights      | No                  | No, unless they independently have edit rights |
| Download current or previous version       | If they can view       | If they can view       | If they can view    | If they can view    | No, unless they can view                       |
| Change privacy, owners, manager, grants    | Yes                    | Yes                    | No                  | No                  | No                                             |
| See grant list for the record              | Yes                    | Yes                    | Own grant only      | Own grant only      | No, unless they are a steward or the grantee   |
| Archive                                    | Steward and `delete`   | Steward and `delete`   | No                  | No                  | No                                             |
| See archived document                      | Steward                | Steward                | No                  | No                  | No                                             |
| Expand own access                          | No                     | No                     | No                  | No                  | No                                             |

Verified backend rules that mobile must preserve:

- `set_document_metadata` and `update_document` call `private.require_protected_session()` and `can_edit_document`.
- Grant and revoke call `require_protected_session` and `is_record_steward`. Grant also requires privacy `shared` and refuses the caller as grantee.
- An edit grant does not allow sharing, including a self-grant or a grant to another member. Hosted tests already cover editor, admin, outsider, self-grant, and widen attempts.
- Family Admin has no private-document override. Hosted tests already show an admin cannot read a private document or grant on it.
- Cross-family grants fail. The RPC requires the grantee to belong to the record’s family, and a trigger requires the grant to point at a same-family record. Hosted tests already refuse an outsider member id.
- Revoking a grant hides the document on the next query and stops new download links. Removing membership revokes that person’s grants so a later rejoin does not restore them.
- Changing privacy away from `shared` stops grant-based access on the next check. Stored grants remain until revoked. Returning to `shared` would honour those still-active grants. Mobile copy should say that.
- Archive hides the document from everyone except stewards and refuses further edits and uploads.
- Pending owner-link confirmation withholds owner access and steward powers.

## 6. Security risks

### MFA / AAL2

The mobile gate already blocks Documents until the session is protected. Metadata, version, privacy, and grant RPCs all call `require_protected_session`. Edge Functions refuse AAL1 with “Confirm your authenticator to continue”. Restrictive RLS policies hide protected tables at AAL1.

5C.2 must re-read assurance immediately before every new write, upload, and download, as 5C.1 already does for files. A screen mounted under a protected session is not enough.

### Secure token handling

Mobile already stores the session in Keychain/Keystore. Upload path/token and signed download URLs stay in memory and are cleared after success, failure, sign-out, and authorization failure. 5C.2 must keep that contract for historical downloads and new-version uploads. Do not put version secrets in navigation params.

### Upload credential cleanup

Keep finish-on-interrupt, host allowlisting, path-shape checks, and `x-upsert: false`. New-version upload must use the same helper. Three unexpired pending uploads per document remain the server cap.

### Signed URL and Storage path exposure

Clients still cannot select `object_path`. `document-url` returns a 60-second URL. Mobile must download immediately and discard the URL. UI must never show a path, token, or signed URL. Historical downloads use version ids only.

Revocation cannot recall a URL already issued. That 60-second limit remains inherent.

### Access revocation

New list, detail, download, and upload-finish checks fail immediately after revoke, membership end, privacy change, or archive. Mobile must reload after those events and wipe vault cache when leaving detail, switching family, or signing out.

If a steward leaves a previously downloaded cache file on screen after revoke, that is a local-device residue risk. Clear preview state on reload failure.

### RLS enforcement

Reads stay on user-scoped PostgREST queries. Writes stay on RPCs. The app must not treat a hidden control as authorization. Ended owner rows are already hidden by RLS (`ended_at is null`). Steward helpers must keep using current owner ids only.

### Audit logging

Existing RPCs already write `document.updated`, `document.metadata_updated`, `document.version_added`, `document.current_version_changed`, `document.privacy_changed`, `document.owners_changed`, `document.manager_changed`, `document.archived`, `document.downloaded`, `record_access.granted`, and `record_access.revoked`. Metadata audit stores no description, tags, or dates. Grant audit stores member ids and access level only.

Mobile must not add a client-side audit writer. Do not use `audit_logs` as the grantor display source: stewards are not automatically audit readers.

### Cross-family isolation

Every list and detail query already includes the active `family_id`. RLS still hides the other family. Family switch already wipes vault state. Grant and owner pickers must use people from the active family only.

### Residual risks to carry into implementation

- Client-side authorization remains a UX layer only.
- Grant to a removed family member is not blocked by the current RPC. UI filtering is required; a migration is out of scope.
- Signed URLs on device remain a 5C limitation.
- Cache files remain a local-device risk.
- HEIC preview remains OS-dependent.
- iOS native behaviour remains unverified.
- Admins with `view_audit_log` can still see that a document was opened, identifiers only. That Phase 6 question is unchanged.
- Backup/restore is still unapproved. Real family documents must wait.

## 7. Testing strategy

Use synthetic accounts and synthetic files only. Do not contact production. Do not weaken existing tests.

### Unit tests

Add Node Vitest coverage under `apps/mobile/src/**/*.test.ts`:

- Metadata and title payload mapping onto `update_document` and `set_document_metadata`
- Tag parsing, date order, and empty-date clears
- Steward versus editor UI helpers, including pending owner confirmation and archived records
- Grant-list mapping, grantor name fallback, and active-member picker filtering
- Version history mapping: current flag, upload date, effective dates kept separate from document expiry
- New-version start body includes label, effective dates, and make current
- Duplicate in-flight refusal still holds for a second version
- Interrupted new-version upload still calls `finish` and clears credentials
- Historical download uses version id only and never surfaces a signed URL
- Error mapping for MFA, `Not allowed`, archived writes, and “Share this record before granting access”
- No-secrets scan still covers new helpers

Existing local database tests remain the metadata, version, and grant baseline, including AAL1 metadata refusal and expiry independence from `effective_to`.

### Component tests

The repo currently has no React Native component-test harness, and Vitest runs mobile tests in Node. 5C.2 should not add a new test dependency unless review later approves one.

Until then, keep screen logic in testable helpers: form validation, picker filtering, steward visibility, version row actions, and confirmation copy. Device walkthrough covers layout and native controls.

### Hosted authorization tests

Re-run `npm run test:hosted` against development only after implementation. Existing hosted suites already cover:

- Hidden records until a grant exists
- Editor, admin, and outsider grant refusal
- Editor self-grant and widen refusal
- Immediate revoke
- Admin inability to set owners or grant a private document
- Download stop after membership revoke, with the 60-second issued-link limitation
- Family Admin private-document isolation

Hosted suites do not currently call `set_document_metadata`. Local metadata tests cover that RPC. A later hosted metadata case would be useful and would not need a migration.

### Android emulator tests

Development debug app, hosted development, synthetic data:

- Password-only session still cannot open Documents
- Editor can change title, description, tags, category, expiry, and renewal; viewer cannot
- AAL2 remains required for those saves
- Detail still shows owners, manager, and privacy after edit
- Upload version 2 as a renewal; version 1 remains downloadable
- Historical download and make current
- Duplicate tap does not start two uploads
- Interrupt an upload and confirm the document stays usable
- Steward sets privacy to shared, grants view, sees grantor, revokes, and the grantee immediately loses list, detail, and download
- Editor with edit grant can upload a version and cannot open sharing
- Family Admin still cannot open a private document
- Other family still cannot see Family A titles
- Removed member disappears from the grant picker and loses access
- Confirmations for revoke, privacy, owners, manager, and archive
- Cache wipe, no path/token/URL in the UI dump

### iOS simulator / device tests

Repeat the same synthetic walkthrough when Xcode and `simctl` are available. Until then, iOS remains a condition. Bundle export is not iOS runtime testing. Camera capture may still need a physical device.

### Cross-platform regression

- Edit metadata on mobile, read the same values on web, then reverse
- Upload a version on one platform, download that version and the previous version on the other
- Grant on web, open on mobile; revoke on mobile, confirm web 404 / `Not allowed`
- Same privacy, owners, manager, current version, and dates on both platforms
- Web CSP stays `connect-src 'self'`
- `npm run check`, mobile typecheck, and `bundle:check`
- Signed-in web vault still works, including the known stale privacy selector until that follow-up lands

## 8. Implementation stages

Do not start these until this plan is reviewed. Each stage stays on development with synthetic data.

1. **Read-path completion.** Load version dates, grant ids, grantor ids, delete permission, and active memberships. Keep ended owners excluded. No UI authorization trust.
2. **Metadata edit.** Add `DocumentEdit`. Call `update_document` and `set_document_metadata`. Controlled fields. Reload detail after save.
3. **Versions and renewal.** History section, upload dates, historical download, new-version form, make current, duplicate confirm, interrupted-upload handling. Pass label and effective dates. No overwrite.
4. **Sharing and stewardship.** Privacy, grant list with grantor, grant, revoke, owners, manager, archive, confirmations. Active-member picker. Immediate reload after revoke.
5. **Hardening and QA.** Assurance re-check, cache wipe, unit tests, Android synthetic walkthrough, iOS when available, `npm run check`, hosted development regression, web/mobile cross-check.

Reminders, insurance, investments, calendar, document-to-record links, backup changes, and Phase 5D stay out.

## 9. Dependencies and compatibility

| Item                    | Status                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Expo SDK / React Native | Stay on Expo ~58.1.4 and React Native 0.88.2.                                                                         |
| Existing vault packages | Reuse document picker, image picker, file system, and sharing from 5C.1.                                              |
| New packages            | None required. Date fields can stay `YYYY-MM-DD` text.                                                                |
| Shared validation       | `updateDocumentSchema`, `updateDocumentMetadataSchema`, privacy/owner/manager/grant schemas already exist.            |
| Edge Functions          | Existing `document-upload` and `document-url` on development.                                                         |
| Web CSP                 | Unchanged. Mobile continues to call Edge Functions directly.                                                          |
| Android debug build     | Assessment left it untouched. Later implementation will need a new JS bundle; native module changes are not expected. |
| iOS                     | Still blocked on local Xcode tooling.                                                                                 |
| Database                | Current development schema is sufficient for 5C.2 UI.                                                                 |
| Reminders               | Incompatible with a no-migration phase.                                                                               |

Web and mobile must keep the same metadata fields, privacy meanings, version immutability, and steward rules. Download transport can stay different: web same-origin stream, mobile `document-url`.

## 10. Unresolved issues

1. **iOS native vault is unverified.** Xcode and `simctl` are still unavailable on this machine.
2. **Reminders cannot be built in this phase.** There is no reminders table or scheduled job. Dashboard windows are not reminders.
3. **Document expiry is not access expiry.** `expires_on` and `renewal_on` do not revoke viewing or downloads. Version `effective_to` is a file-effective date only.
4. **Grant RPC does not require an active membership.** Same-family membership of `family_members` is enough. UI must hide removed people. A database check needs a later migration.
5. **Grants have no expiry.** “Expired access” in product language currently means revoked grant, ended membership, privacy change, or archive.
6. **Privacy change away from shared leaves grant rows in place.** Access stops immediately; returning to shared would honour still-active grants.
7. **Who granted access is stored and unused by current UIs.** Mobile can display it from `granted_by_user_id` and `linked_user_id` without a migration.
8. **Web privacy, manager, and owner controls can stay stale after an in-place save.** Authorization remains correct. Mobile must not copy uncontrolled `defaultValue` behaviour.
9. **Web version history omits upload dates; web grant list omits grantor.** Mobile should show both. Web can follow later.
10. **Mobile listing still lacks web privacy, owner, manager, missing-file, and archived filters.** Query helpers already accept some of those filters; owner filtering is still missing on mobile.
11. **HEIC/HEIF remains download-only when the OS cannot preview it.**
12. **Interrupted upload and live revocation still need a device pass.** Unit tests cover both.
13. **No React Native component-test harness.** Screen behaviour will rely on helper tests plus device QA unless a later review approves a test dependency.
14. **Hosted tests do not yet call `set_document_metadata`.** Local tests do.
15. **`identity-and-access.md` still says the apps have no sharing screen.** That sentence is stale for web.
16. **Backup/restore is still not approved.** Real family documents must wait.
17. **Synthetic QA documents remain on hosted development.**
18. **Overview still shows sample financial data.** Pre-existing and out of scope.

## Future reminder design

Do not implement this in Phase 5C.2.

When Milestone 7 adds reminders, use document dates and keep version dates separate.

| Source                                   | Reminder use                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| `documents.expires_on`                   | Document expiry. Identity, legal, property, and policy files stored in the vault. |
| `documents.renewal_on`                   | Planned renewal. Often earlier than expiry.                                       |
| Category `insurance` plus document dates | Policy-related vault files until `insurance_policies` exists.                     |
| Category `property` plus document dates  | Property document expiries until property records exist.                          |
| Category `legal` plus document dates     | Legal document expiries.                                                          |
| `document_versions.effective_to`         | Version coverage end only. Never treat this as document expiry.                   |

A later reminder row should store family id, document id, reminder kind (`expiry` or `renewal`), due date copied from the document field, and recipient rules that follow current view authorization. A daily job may materialise upcoming reminders. It must not mark a document renewed. Renewal remains a human metadata edit and, when a new file arrives, a new version.

Until policy and property tables exist, category plus document dates are the only available signals. `document_relationships` is still planned, so reminders cannot yet hang off a policy or asset id.

Dashboard 30-day lists can stay as they are. They are not a notification system.

## Recommendation

**READY WITH CONDITIONS**

The backend for metadata edit, versioning, historical download, steward sharing, MFA, RLS, and audit is already in place. Mobile 5C.2 can be implemented without a migration, a new Edge Function, or a new package, by reusing `update_document`, `set_document_metadata`, `document-upload`, `document-url`, `set_current_document_version`, `grant_record_access`, and `revoke_record_access`.

Conditions before treating 5C.2 as complete:

- Keep the phase development-only, synthetic-data-only, and migration-free.
- Do not implement reminders.
- Re-check AAL2 before every management write, upload, and download.
- Keep overwrite unavailable. Every new file is a new version.
- Show grantor, grant list, and revoke only through steward UI, with database checks remaining authoritative.
- Limit the grant picker to active members of the current family.
- Use controlled privacy and sharing fields.
- Distinguish document expiry from version `effective_to` in every date label.
- Complete an Android synthetic walkthrough of edit, renewal, historical download, grant, and revoke.
- Leave iOS unverified until a simulator or device pass exists.
- Do not enter real family documents while backup/restore remains unapproved.
- Do not start Phase 5D.

Stop after this assessment.
