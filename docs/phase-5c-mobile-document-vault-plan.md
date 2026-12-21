# Phase 5C mobile Document Vault plan

**Read-only assessment.** No mobile UI, web fix, migration, Edge Function, or hosted change was made for this plan.

Development only. Production was not contacted. Synthetic data only. No real family documents. No paid services. Existing deployed migrations must not be modified. CSP and security policies must not be weakened. Insurance and investment modules stay locked.

Phase 5B Web Document Vault passed hosted development QA with conditions. Phase 5C is the Android and iOS vault, plus one web follow-up: the stale privacy selector. This document is the implementation plan. Implementation waits for review.

## Current mobile architecture

The Expo app in `apps/mobile` is a working sign-in and family workspace client. Documents is still a placeholder.

| Area        | What exists today                                                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime     | Expo SDK ~58.1.4, React Native 0.88.2, React 19.3.0                                                                                                 |
| Navigation  | React Navigation bottom tabs: Overview, Family, More, Settings. Native stack under More.                                                            |
| Documents   | `More` → `ModuleScreen` for `documents`. Copy says “Coming in Milestone 6”.                                                                         |
| Auth        | Email/password sign-in. MFA enroll/challenge screens. App root refuses family UI until `readAssurance` returns `protected`.                         |
| Session     | `@pokkisham/api-client` with the publishable key. Session persisted through `expo-secure-store`, chunked for Keychain/Keystore. Never AsyncStorage. |
| Data        | Queries as the signed-in user. Family screens reload on focus. Writes go through RPCs in `apps/mobile/src/actions.ts`.                              |
| Permissions | `get_my_permissions` is already loaded with family details. Membership rows include `member_id`.                                                    |
| UI          | Theme tokens from `@pokkisham/ui-tokens`. Shared `Card`, `Badge`, `ScreenTitle`, form controls. Development “synthetic data only” strip.            |
| Files       | No document picker, image picker, camera, file-system, or sharing packages. `app.json` plugins: `expo-secure-store` only.                           |
| Tests       | `npm run check` typechecks mobile and lints it. Vitest currently has no `apps/mobile` tests. Mobile bundle check: `expo export`.                    |
| Config      | `apps/mobile/.env.example` lists public URL, publishable key, site URL, and app env only.                                                           |

The app already talks to Supabase Auth, PostgREST, and RPCs. It does not yet call `document-upload` or `document-url`.

Workspace identity is thinner than the web workspace. `MobileFamily` has `familyId`, name, currency, and role name. It does not yet carry the caller’s `memberId`. Document stewardship needs that id. Family details already load `family_memberships.member_id`, so the vault can resolve the current member from the active membership without a new backend field.

Overview still uses sample financial data. That is pre-existing Milestone 2/3 work and stays out of this phase.

### What the backend already provides

The document backend and Phase 5A metadata are live on hosted development (`20261222100000_document_metadata.sql` applied). Phase 5C does not need a new migration.

Documents already have title, category, privacy, manager, owners, current version, archive state, description, tags, `expires_on`, and `renewal_on`. Clients can `SELECT` those fields through RLS. Clients cannot select `document_versions.object_path` or upload deadlines.

| RPC / function                                                                                    | Mobile use                                              |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| RLS `documents`, `document_owners`, `document_versions`, `record_access_grants`, `family_members` | Dashboard, list, detail, versions, grants               |
| `get_my_permissions`                                                                              | Show create/edit/archive affordances only               |
| `create_document`, `set_document_metadata`, `update_document`                                     | Create and edit                                         |
| `document-upload` `start` / `finish`                                                              | First file and new versions                             |
| `document-url`                                                                                    | Authorized download after `authorize_document_download` |
| `set_current_document_version`                                                                    | Make an available historical version current            |
| `set_document_privacy`, `set_document_owners`, `set_document_manager`, `archive_document`         | Steward actions                                         |
| `grant_record_access`, `revoke_record_access`                                                     | Steward sharing on `shared` documents                   |

All of these require a protected session: AAL2 and a live verified TOTP factor. Service-role completion RPCs stay unavailable to clients. The private `documents` bucket still has no client Storage policies.

`create_document` still writes title, category, privacy, and owners only. Metadata is a second RPC, as on the web. A document can exist with no current file until the first verified upload finishes.

Expiry and renewal on the dashboard use document `expires_on` / `renewal_on`, matching Phase 5B. Version `effective_from` / `effective_to` stay on the version upload form.

### Web vault to match, not copy blindly

Phase 5B web already implements the product rules the mobile screens must preserve:

- Dashboard counts, category breakdown, recent documents, and 30-day expiry/renewal windows over RLS-visible rows only.
- Search, category/privacy/owner/manager filters, sorting, missing-file, and steward archive view.
- Create, detail, edit, version history, previous-version download, steward sharing.
- Magic-byte type sniffing, 20 MB limit, JPEG/PNG inline preview, HEIC/HEIF/PDF download.
- Hidden documents 404 on the web. Unauthorized downloads return `Not allowed` without existence details.
- Editors with an edit grant can upload versions and cannot share.

Mobile should reuse the same query columns, validation schemas, steward helpers, and error copy. It should not reuse web cookie routes or browser CSP assumptions.

## Required Expo packages

Install with `npx expo install` so versions match Expo SDK 58. All of these are included in Expo Go. No paid native module or cloud conversion service is required.

| Package                | Recommended SDK 58 version | Why                                                                   |
| ---------------------- | -------------------------- | --------------------------------------------------------------------- |
| `expo-document-picker` | `~58.0.5`                  | Device Files / document providers for PDF and images                  |
| `expo-image-picker`    | `~58.0.10`                 | Camera capture and photo library, including HEIC                      |
| `expo-file-system`     | `~58.0.18`                 | Read picked bytes, size checks, upload with progress, cache downloads |
| `expo-sharing`         | `~58.0.24`                 | Fallback when native preview cannot open a PDF or HEIC                |

Optional, only if `File.preview` / `File.canPreview` from `expo-file-system` is insufficient on a target OS: none. Prefer the SDK 58 File preview API, then `expo-sharing`.

Do not add:

- A service-role or secret key package
- A third-party HEIC converter
- AsyncStorage for sessions or document files
- Client Storage helpers that list or sign objects
- `expo-camera` unless image-picker camera capture proves insufficient. `launchCameraAsync` already covers capture.

### App config changes needed at implementation time

`apps/mobile/app.json` currently has no camera or photo permission copy. Add the `expo-image-picker` plugin with Pokkisham-specific strings, for example:

- Camera: “Pokkisham uses the camera so you can photograph a document for the family vault.”
- Photos: “Pokkisham uses your photo library so you can add an existing document image.”

Request camera and library permission only when the user chooses that source. Handle denial with a helpful message and the other upload sources.

Keep `expo-file-system` file sharing for the iOS Files app **disabled**. Downloaded vault files should stay in the app cache, not become visible through iTunes/Files sharing.

Microphone is not required for still capture. Do not request it.

## Screen breakdown

Unlock Documents in mobile navigation. Leave Investments, Insurance, Calendar, and Reports as placeholders. `APP_MODULES` can keep milestone 6 for Documents; mobile availability should follow the web pattern of unlocking Documents explicitly.

**Recommended navigation:** a Documents tab, matching the Phase 5 plan and the web phone nav where Documents is primary. More remains the overflow for locked modules. If a fifth tab proves cramped on small Android widths, keep Documents under More and replace the placeholder with the real stack. Either choice uses the same stack screens.

Add a native stack for Documents. Prefer native headers, back gestures, and platform pickers.

| Screen             | Purpose                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DocumentsHome`    | Dashboard plus listing: totals, category breakdown, recently added, expiring/renewing, search, filters, sort, privacy badges, Add document when `create` is present |
| `DocumentCreate`   | Title, category, privacy, owners, optional description/tags/dates, optional first file                                                                              |
| `DocumentDetail`   | Title, description, category, tags, legal owners, manager, expiry, renewal, privacy, current file, versions, edit/share entry points                                |
| `DocumentEdit`     | Title/category and metadata. Editors only.                                                                                                                          |
| `DocumentUpload`   | First file or new version: source picker, progress, failure                                                                                                         |
| `DocumentVersions` | Can be a section of detail rather than a separate route                                                                                                             |
| `DocumentShare`    | Steward-only privacy, owners, manager, grants, archive. Hidden unless the loaded record says the caller is a steward. Database remains the authority.               |

### Dashboard

Compute only from rows RLS returns for the active `family_id`, same as web `summarizeDocuments`:

- Total visible documents
- Category breakdown
- Recently added, latest five by `created_at`
- Expiring in the next 30 days from `expires_on`
- Renewal due in the next 30 days from `renewal_on`

Missing-file count can stay, as on the web dashboard. Dashboard numbers stay unfiltered. Listing filters apply only to the list.

Empty, loading, and error states: no workspace, no visible documents, load failure, pull-to-refresh.

### Listing

Match web query behaviour:

- Search title with escaped `ilike` wildcards
- Category chips or a native filter sheet
- Sort: newest, title, category, expiry
- Privacy indicators on every row
- Optional owner, manager, missing file, and archived filters. Archived rows appear only when the database returns them to a steward.

On phones, replace the web table with stacked cards. iPad (`supportsTablet: true`) may use a wider two-column card layout. Do not fetch every family document and filter in memory. Query as the user with `family_id` and the same filter rules as `loadVisibleDocuments`.

### Create and edit

Reuse `@pokkisham/validation` document schemas already used by the web forms. Default privacy is private. Owner picker uses family people. The creator becomes manager; the backend already does this.

If a first file is chosen, create metadata first, then upload. If upload fails, keep the document and show the empty-file state with retry.

### Detail

Show every requested field. Resolve owner and manager names from `family_members`. Privacy badge. Current file preview/download. Version list with previous-version download. Pending versions for the uploader may show as in progress. Rejected versions may be shown to their uploader, matching the backend visibility rule; web currently lists returned versions without a dedicated rejected panel.

Edit, upload, and “make current” appear only when UI helpers say the caller can edit. Steward panels appear only for manager or confirmed legal owner. Pending owner-link confirmation still withholds steward UI.

### Sharing

Steward-only grant and revoke. Show current grants to stewards. Grantees may see their own grant through RLS, but grant management UI stays steward-only. Sharing is offered only when privacy is `shared`, matching the web copy. Editors cannot grant, including to themselves. Family Admin has no private-document override and no backdoor.

Confirm before archive, revoke, privacy change, and owner/manager change.

### Web follow-up in this phase

Phase 5B QA found that `PrivacyForm` uses `defaultValue={privacy}`. After an in-place save, the heading updates and the select can still show Private until reload. Authorization was correct.

Plan the fix without changing `set_document_privacy` or any other RPC:

- Remount the privacy select from the refreshed server privacy, for example `key={privacy}`, or switch that field to a controlled value that follows the saved privacy.
- Apply the same uncontrolled-input refresh to `ManagerForm` (`defaultValue={managerId}`) and `OwnersForm` (`defaultChecked`), which have the same stale-state risk after in-place save.
- Leave create-form `defaultValue="private"` alone. That form is not an in-place edit of an existing record.

Do not change authorization behaviour.

## Upload and download architecture

Web CSP `connect-src 'self'` is why the browser uses same-origin `/api/documents/upload` and `/api/documents/versions/[versionId]/file`. Those routes keep Storage paths, upload tokens, and signed URLs on the Next.js server.

Mobile is not bound by that CSP. It already holds the user session and already calls Supabase with the publishable key. The Phase 5 plan allowed mobile to call the Edge Functions directly. That remains the right mobile path, as long as secrets stay in memory and Storage stays private.

Do not send mobile uploads through the web cookie routes. Those routes authenticate a browser session, not a mobile bearer client. Do not add Supabase hosts to web CSP.

```mermaid
flowchart LR
  Mobile[Mobile app with user JWT]
  RPC[Postgres RPCs and RLS]
  Upload[document-upload]
  Download[document-url]
  Bucket[(Private documents bucket)]
  Mobile --> RPC
  Mobile --> Upload
  Mobile --> Download
  Upload --> Bucket
  Download --> Bucket
```

### Upload flow

1. User picks a file, photo, or camera capture.
2. Copy picker output into the app cache (`copyToCacheDirectory: true`) so it can be read immediately.
3. Read size. Refuse empty files and files over 20 MB before any network call.
4. Read enough leading bytes to sniff the real type. Accept PDF, JPEG, PNG, HEIC, and HEIF. Ignore file name and picker MIME type.
5. Re-check that the session is still `protected`.
6. `POST /functions/v1/document-upload` with `action: 'start'`, document id, sniffed MIME, size, filename, optional label and effective dates. Authorization header is the user access token. `apikey` is the publishable key.
7. Keep `path` and upload `token` in memory only. Validate that `path` matches `<family>/<document>/<version>` and ends with the reserved version id, as the web proxy does.
8. PUT the bytes to the one-time signed upload URL on the configured Supabase host only, with the sniffed `Content-Type` and `x-upsert: false`.
9. Report progress from `expo-file-system` `File.upload` / `createUploadTask` (`bytesSent` / `totalBytes`). Allow cancel.
10. `POST` `action: 'finish'` with `versionId`. On interruption or Storage failure, still call `finish` so a pending version can be rejected.
11. UI receives version id/number only after success. Discard path and token.

The Edge Function still re-reads stored bytes, checks magic-byte type, exact size, and SHA-256. Client sniffing is a first filter, not the authority.

Camera captures are usually JPEG. Photo library and Files may yield HEIC. Keep the original bytes. Do not recompress through a paid service. If a modern phone photo exceeds 20 MB, show the existing size error.

At most three unexpired pending uploads per document. Surface “Finish the uploads already in progress first” rather than retrying blindly.

### Download flow

1. User opens or downloads an available version they can already see.
2. Re-check protected session.
3. `POST /functions/v1/document-url` with `versionId` and the user access token.
4. Accept a signed URL only when it is HTTPS on the configured Supabase host, or local HTTP in local development, matching the web download helper.
5. Fetch the bytes immediately into the app cache. Discard the URL.
6. Preview JPEG/PNG in-app from the local file. PDF: native preview if the OS can open it, otherwise share/save sheet. HEIC/HEIF: preview only when the OS can decode it; otherwise download-only, matching the Phase 5B condition.
7. Delete or overwrite cache files when leaving the screen, switching family, or signing out.

Never display, log, persist, or put into navigation params: Storage paths, upload tokens, signed URLs, or service-role material.

Web downloads should keep using the same-origin stream. Mobile downloads use `document-url` because that is the existing server-authorized issuer for non-browser clients. A later streaming Edge Function could keep signed URLs off the device entirely. That is not required for Phase 5C and would be a new function deployment. Do not add it unless review asks for it.

`document-url` still writes `document.downloaded`. Mobile must not skip that function.

### Shared helpers

Magic-byte sniffing currently lives in `apps/web/src/lib/document-bytes.ts` and `backend/supabase/functions/_shared/document-rules.ts`. Mobile should not become a third divergent copy if a small shared module can be imported by web and mobile without pulling Next.js or Deno into the app. A pure TypeScript helper in `packages/validation` or a new tiny package is acceptable. Do not import Edge Function source into Expo.

Steward and edit UI helpers can move from `apps/web/src/lib/document-access.ts` into a shared package, or be duplicated carefully. Database checks remain mandatory either way.

## Authentication and MFA handling

The existing mobile gate stays:

- No Supabase config: sample-data mode, no vault.
- Signed out: `SignInScreen`.
- Signed in without verified TOTP: enroll.
- Signed in with verified TOTP but not AAL2: challenge.
- `protected`: family UI, including Documents.

Vault screens render only after that gate. Document reads, RPCs, and Edge Function calls still fail closed if the session is AAL1, the factor was removed, or the token expired.

`useAssurance` already re-checks on restore, refresh, and return to foreground. Upload and download should re-read assurance immediately before the Edge Function call, not only at screen mount.

Session storage stays in Keychain/Keystore through the existing chunked SecureStore adapter. Do not store document bytes, signed URLs, or upload tokens there.

If an Edge Function returns 401, send the user to sign-in. If it returns 403 with the authenticator message, send the user to MFA. Other authorization failures use generic copy and must not reveal hidden titles.

Sign-out clears the workspace key already used by `WorkspaceProvider`. Also drop in-memory upload state and vault cache files.

No service-role credentials in mobile. The existing no-secrets test already scans `apps/mobile/src`.

## Authorization matrix

All rows assume an active membership and a protected AAL2 session. The UI hides controls; Postgres decides.

| Action                                         | Manager                | Confirmed legal owner  | Editor / edit grant | Viewer / view grant | Family Admin with no record access             |
| ---------------------------------------------- | ---------------------- | ---------------------- | ------------------- | ------------------- | ---------------------------------------------- |
| See private document                           | Yes                    | Yes                    | No                  | No                  | No                                             |
| See family document                            | If `view`              | If `view`              | If `view`           | If `view`           | If `view`                                      |
| See admin_only document                        | Yes                    | Yes                    | No                  | No                  | Yes, only with `view` and `manage_family`      |
| See shared document                            | Yes                    | Yes                    | If granted          | If granted          | Only if granted or otherwise allowed           |
| Create document                                | If `create`            | If `create`            | If `create`         | No                  | Only if their role has `create`                |
| Edit title/category/metadata or add version    | If `can_edit_document` | If `can_edit_document` | If edit rights      | No                  | No, unless they independently have edit rights |
| Download current or previous version           | If they can view       | If they can view       | If they can view    | If they can view    | No, unless they can view                       |
| Change privacy, owners, manager, grants        | Yes                    | Yes                    | No                  | No                  | No                                             |
| Archive                                        | Steward + `delete`     | Steward + `delete`     | No                  | No                  | No                                             |
| See archived document                          | Steward                | Steward                | No                  | No                  | No                                             |
| Enumerate hidden documents by search or counts | No                     | No                     | No                  | No                  | No                                             |

Pending owner-link confirmation still withholds owner access. Mobile must not treat legal ownership as access until the manager confirms it.

Cross-family isolation: every query includes the active `family_id`, and RLS still hides the other family. Switching family must drop the previous family’s list and detail state, using the same “results for a previous key are never shown” pattern as `useLoader`.

Revocation is immediate for new reads, new download authorizations, and new upload finishes. An already issued 60-second signed URL remains usable until it expires. That limit is inherent to signed URLs.

## Testing strategy

Keep existing database, function, and hosted document tests as the authorization baseline. Do not weaken them.

Add unit tests that do not need a device:

- File size and magic-byte acceptance for PDF/JPEG/PNG/HEIC/HEIF, and rejection of renamed non-matching files
- Upload start-grant validation: path shape, version suffix, configured host
- Download URL host allowlist and secret-leak detection
- Document filter parsing and title-search escaping, if shared with web
- Dashboard summary over already-authorized rows
- Steward vs editor UI helpers
- Error mapping for 401, MFA 403, `Not allowed`, size, type, interrupted upload
- No-secrets scan still covers new mobile helpers

Include `apps/mobile/src/**/*.test.ts` in Vitest when those tests are added. Current Vitest config does not run mobile tests.

Device / simulator checks on both Android and iOS, development project only, synthetic files only:

- Password-only session cannot open Documents
- Dashboard counts match visible records and ignore hidden ones
- Search, category filter, sort, privacy badge
- Create private document, upload synthetic PDF, JPEG/PNG, and HEIC if the device can supply one
- Oversize and wrong-type files fail before or at finish, with a helpful message
- Upload progress and cancel/failure
- Detail metadata, versions, previous-version download
- JPEG/PNG preview; HEIC download-only when preview is unavailable
- Steward grant/revoke; editor cannot share; admin cannot open a private record; other family cannot see Family A titles
- Revoke, then list/detail/download fail immediately
- Confirmation dialogs for archive, revoke, and privacy change
- Empty, loading, error, and permission-denied picker states
- Tablet and small-phone layouts
- Light and dark theme, accessibility labels, development banner

Regression after implementation:

- `npm run check`
- Mobile typecheck and `bundle:check`
- `npm run test:hosted` against development only
- Signed-in web vault still works, including the privacy-selector fix
- CSP still `connect-src 'self'`

Do not upload real documents. Do not run hosted tests against production.

## Implementation stages

Do not start these until this plan is reviewed.

1. **Web follow-up and shared rules.** Fix the stale privacy/manager/owner controls. Extract or share sniffing, labels, and query helpers. No authorization change. No CSP change.
2. **Mobile navigation and read path.** Unlock Documents. Resolve current `memberId`. Dashboard, listing, detail, version metadata. RLS reads only. Empty/loading/error states.
3. **Create and upload.** Metadata create, picker/camera/library, 20 MB and magic-byte checks, progress, failure cleanup, empty-file state.
4. **Versions and secure download.** New version upload, history, previous-version download, make current, cache-and-discard signed URLs, HEIC download-only fallback.
5. **Stewardship and sharing.** Edit metadata, privacy, owners, manager, grants, archive, confirmations. Steward UI hidden from others. Immediate revoke checks.
6. **Hardening and QA.** Permission copy, cache wipe on sign-out/family switch, no-secrets, unit tests, Android and iOS synthetic walkthrough, `npm run check`, hosted development regression.

Insurance, investments, calendar reminders, and document-to-record links stay out of this phase.

## Potential technical limitations

- **Signed URLs on device.** Unlike the web proxy, the mobile process briefly holds the 60-second download URL and the one-time upload token. That is required by the current Edge Function contract. They must not be stored or shown. Revocation cannot recall a URL already issued.
- **HEIC/HEIF preview.** iOS can usually decode HEIC. Many Android devices cannot. Phase 5C may keep HEIC/HEIF download-only, as Phase 5B did for the browser.
- **PDF preview.** In-app PDF rendering is uneven. Native preview or a share sheet is acceptable.
- **Expo Go vs a development build.** The listed packages work in Expo Go. Custom iOS permission strings and a later store build need a native binary. Local simulators are enough for this phase. Do not buy EAS or other paid build services without approval.
- **Simulator cameras.** Camera capture may need a physical device. Photo library and Files still cover the other sources.
- **Large files.** A 20 MB photo can be memory-heavy if fully buffered. Prefer streaming upload from the cache file. Sniff only the header.
- **iOS photo export.** The picker may return HEIC or a converted JPEG depending on OS settings. Both are allowed if magic bytes match.
- **Progress on signed PUT.** Use binary upload with progress. Multipart framing is the wrong shape for the current Storage signed upload.
- **Three pending uploads.** Abandoned starts consume that cap until they expire.
- **Orphan objects.** Still no cleanup job. Interrupted uploads may leave unusable Storage objects until that later work.
- **Cache residue.** Downloaded files in app cache are a local-device risk. Wipe them on sign-out and family switch. Do not enable iOS Files sharing for the app container.
- **Milestone numbers.** README, `APP_MODULES`, and this Phase 5C request still disagree. Unlocking Documents must not unlock investments or insurance.
- **Stale docs.** Architecture overview still describes Milestone 2. Phase 5A review still says the metadata migration was not pushed. Hosted development already has `20261222100000`.
- **Backup/restore.** Still not operationally approved. The mobile vault can be built with synthetic development data. Real family documents must wait.
- **Overview sample data.** Remains fictional and out of scope.
- **No mobile E2E harness yet.** Authorization remains proven by database and hosted tests. Mobile QA is a signed-in device walkthrough plus unit tests.

## Boundaries for later implementation

- Development environment only
- No production access or changes
- Synthetic data only
- No paid services
- No production deployment
- Do not modify previously deployed migrations
- No new migration unless review later requires one
- Do not weaken CSP or security policies
- Do not enable investment or insurance modules
- Do not put a secret key in `apps/mobile`
- Do not enable public Storage access
- Do not start implementation until this assessment is accepted

Stop after this assessment.
