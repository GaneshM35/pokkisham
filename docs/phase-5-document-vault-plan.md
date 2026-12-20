# Phase 5 document vault plan

**Read-only assessment.** No UI, migration, Edge Function, or hosted change was made for this plan.

Phase 5 here means the Document Vault UI requested for this stage. The product roadmap still labels Documents as Milestone 6 in `packages/shared-types` and Milestone 7 in the README. Those numbers should be aligned later. This plan does not enable insurance or investment modules.

Development only. Production must not be contacted. No real family documents or financial information. No paid services.

## Current backend capabilities

The document backend already exists. The apps do not yet use it. Web `/documents` and the mobile Documents entry are placeholders.

### Records and privacy

Documents are family records with:

- `title` (1–120 characters)
- `category`: identity, insurance, property, investment, banking, tax, medical, legal, other
- `privacy`: private, shared, family, admin_only
- `managed_by_member_id`
- legal owners in `document_owners`
- `current_version_id`
- archive fields

RLS lets a signed-in AAL2 user read only documents they may view. A Family Admin has no private-document override. `admin_only` is visible to admins only because a steward chose it.

Archived documents remain stored. Only stewards can see them. Documents are never deleted.

### Versions and files

Every upload creates a new numbered version. Finished versions cannot be changed or deleted. A renewal adds a version and can become current without overwriting the previous file.

Clients can select version metadata except `object_path` and upload deadlines. Pending and rejected versions are visible only to their uploader.

The private `documents` bucket allows PDF, JPEG, PNG, HEIC and HEIF, up to 20 MB. Clients have no Storage policies. They cannot list, read, write, overwrite or delete objects, or mint their own signed URLs.

### Upload and download

`document-upload`:

1. `start` reserves a version through `begin_document_version` as the user.
2. The client uploads once with a non-overwriting signed token.
3. `finish` re-checks AAL2, a live verified TOTP factor, uploader identity, expiry and current edit rights.
4. The function reads the stored bytes, checks magic-byte type, exact size and SHA-256, then completes or rejects the version.

`document-url` calls `authorize_document_download` as the user, writes `document.downloaded`, then returns a signed URL valid for 60 seconds.

### Authorization RPCs

| RPC                                            | Purpose                                          |
| ---------------------------------------------- | ------------------------------------------------ |
| `create_document`                              | Create metadata; creator becomes manager         |
| `update_document`                              | Change title and category                        |
| `begin_document_version`                       | Reserve the next version                         |
| `set_current_document_version`                 | Switch current version without rewriting history |
| `set_document_privacy`                         | Steward-only privacy change                      |
| `archive_document`                             | Steward + `delete` permission                    |
| `set_document_owners`                          | Steward-only; ended owners are kept              |
| `set_document_manager`                         | Steward-only                                     |
| `grant_record_access` / `revoke_record_access` | Steward-only sharing on `shared` documents       |
| `authorize_document_download`                  | View check + audit                               |
| `authorize_document_upload_finish`             | Live upload-finish preflight                     |

All of these require a protected session after the MFA migration. Service-role completion RPCs stay unavailable to clients.

### Existing tests

- `backend/database/tests/documents.test.ts`: privacy, versions, uploads, archive, audit
- `backend/database/tests/record-authorization.test.ts`: grants, owners, manager
- `backend/database/tests/mfa.test.ts` and catalogue tests: AAL2, private bucket, no client Storage
- `backend/supabase/functions/_shared/document-handlers.test.ts`: AAL2, type sniffing, signed URL lifetime
- `backend/database/hosted/documents.test.ts` and `authorization.test.ts`: development-only hosted checks

### What the apps have today

Web:

- Next.js App Router, server-only Supabase client, `httpOnly` cookies
- CSP `connect-src 'self'`, `img-src 'self' blob: data:`, `object-src 'none'`
- No browser Supabase client
- Family, settings, MFA and audit screens already follow “RPC for writes, RLS for reads”
- Documents nav is locked because `CURRENT_MILESTONE` is still 2

Mobile:

- Expo app with session in Keychain/Keystore
- Tabs: Overview, Family, More, Settings
- Documents is a placeholder under More
- No document picker, image picker, camera, file-system or sharing packages yet

## Mismatches between backend and requested UI

| Requested UI                                  | Current backend                                                                              | Impact                                                                                    |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Description and tags                          | No columns or tables                                                                         | Cannot ship those fields without a new migration                                          |
| Expiry and renewal dates                      | No document-level dates. Versions have `effective_from` / `effective_to` and `version_label` | Dashboard “expiring” can use current-version `effective_to` only as an approximation      |
| Document dashboard counts, search, filters    | No aggregate view. RLS `SELECT` on `documents` and `document_versions` is enough             | UI must query as the user. A `security_invoker` view is optional, not required            |
| Legal owners and record manager               | Supported                                                                                    | UI can use existing RPCs                                                                  |
| Upload PDF/JPEG/PNG/HEIC, 20 MB               | Supported                                                                                    | UI must reuse Edge Functions                                                              |
| Version history and previous-version download | Supported                                                                                    | UI lists available versions and requests `document-url` by version id                     |
| Sharing grants for stewards                   | Supported. Stewards can read grants; grantees can read their own                             | UI can show current grants to stewards                                                    |
| Hide Storage paths                            | Clients cannot select `object_path`. Upload `start` still returns `path` to the caller       | UI must not display, log or persist that path                                             |
| Short-lived download links                    | Supported                                                                                    | Web CSP currently blocks direct browser fetches to Supabase Storage                       |
| Mobile camera/photo library                   | Backend accepts the file types. Mobile app has no picker packages                            | New Expo packages are needed; no paid service                                             |
| Navigation                                    | Documents still marked unavailable                                                           | Unlock Documents only; leave Investments, Insurance, Calendar and Reports as placeholders |

`create_document` creates metadata only. A document can exist with no current file until the first verified upload finishes. The UI must handle that empty state.

## UI architecture

Keep the existing rule: clients read through RLS and write through RPCs or the two document Edge Functions. The UI never decides access on its own. Hidden buttons are convenience only.

```mermaid
flowchart LR
  Web[Web Server Components and Actions]
  Mobile[Mobile app]
  RPC[Postgres RPCs and RLS]
  Upload[document-upload]
  Download[document-url]
  Bucket[(Private documents bucket)]
  Web --> RPC
  Mobile --> RPC
  Web --> Upload
  Mobile --> Upload
  Web --> Download
  Mobile --> Download
  Upload --> Bucket
  Download --> Bucket
```

Web should keep the session on the server. File bytes should move through same-origin route handlers so CSP does not need a browser path to Supabase Storage.

Mobile already talks to Supabase with the user session. It may call the Edge Functions directly, then fetch the 60-second URL. It must not use a service-role key.

Shared packages:

- `shared-types`: document row types already exist
- `validation`: add document create/edit/upload/share schemas
- `business-logic`: date helpers for expiry windows, no money logic
- no demo documents on the live vault pages

## Web screen design

Unlock Documents in the sidebar and web mobile nav. Leave other future modules locked.

### `/documents` dashboard

- Counts of visible documents, by category, computed only from rows RLS returns
- Recently added: latest visible documents by `created_at`
- Expiring / renewal-related: current versions whose `effective_to` is within a chosen window, clearly labelled as version effective dates until document-level dates exist
- Search by title
- Sort by newest, title, category, expiry
- Filters: category, privacy, owner, manager, archived for stewards, missing file
- Empty state and “Add document” when the user has `create`

Search, counts and filters must be ordinary RLS queries. Do not fetch all family documents and filter in the browser.

### `/documents/new`

- Title, category, privacy
- Owners from `family_members`
- Optional first file
- Manager is the current member; the backend already does this
- After create, upload through the server route if a file was chosen

### `/documents/[id]`

- Metadata, privacy, owners, manager
- Current version preview/download
- Version history with download of previous available versions
- Upload new version
- Steward panels: privacy, owners, manager, grants, archive
- Editor panels: title, category, new version, set current version
- Viewer: read and download only

### `/documents/[id]/versions`

Can be a section of the detail page rather than a separate route.

## Mobile screen design

Add a Documents stack. Prefer a Documents tab, with unfinished modules remaining under More.

Screens:

1. Document list with search and filters
2. Document detail
3. Create document
4. Upload / new version
5. Version history
6. Sharing, only if the database says the user is a steward

Upload sources:

- Files / document picker for PDF and images
- Photo library
- Camera, where the OS supports it

Preview:

- JPEG/PNG in-app
- PDF via the platform viewer or download
- HEIC/HEIF: preview if the OS can decode it, otherwise download

Download uses the 60-second URL immediately. Do not cache signed URLs.

## Component breakdown

Shared conceptually, implemented per platform:

- `DocumentDashboard`
- `DocumentCounts`
- `DocumentFilters`
- `DocumentList`
- `DocumentCard`
- `DocumentForm`
- `OwnerPicker`
- `PrivacyBadge`
- `DocumentDetail`
- `VersionHistory`
- `VersionUpload`
- `DocumentPreview`
- `SharePanel`
- `GrantList`
- `ArchiveButton`

Web can reuse `PageHeader`, `Card`, `Badge`, `Button` and form controls. Mobile can reuse existing `Card`, `Badge` and form patterns.

## API integration plan

### Reads

As the signed-in user:

- `documents` for the active family
- `document_owners` for visible documents
- `document_versions` for visible available versions, plus the caller’s own pending/rejected versions
- `family_members` for owner and manager names
- `record_access_grants` for stewards on that document
- `get_my_permissions` for create/edit/delete affordances

Never select `object_path`. Never query Storage from the client.

### Writes

- Create/update/privacy/owners/manager/archive/share: existing RPCs
- Upload: Edge Function `document-upload` `start` → signed upload → `finish`
- Download: Edge Function `document-url` with `versionId`

### Web transport

1. Server Components load lists and details with the server Supabase client.
2. Server Actions call RPCs.
3. `POST /documents/upload` accepts the file on the server, then performs start/upload/finish with the user session.
4. `GET /documents/versions/[versionId]/file` calls `document-url` on the server and streams the bytes. Preview and download stay same-origin.

This keeps CSP intact and avoids putting signed Storage URLs in browser script.

### Mobile transport

1. Query tables and RPCs with the existing mobile client.
2. Call Edge Functions with the user access token.
3. Upload to the signed token without logging the path.
4. Fetch the download URL immediately and discard it.

## Authorization matrix

All rows assume an active membership and a protected AAL2 session.

| Action                                         | Manager                | Confirmed legal owner  | Editor / edit grant | Viewer / view grant | Family Admin with no record access                     |
| ---------------------------------------------- | ---------------------- | ---------------------- | ------------------- | ------------------- | ------------------------------------------------------ |
| See private document                           | Yes                    | Yes                    | No                  | No                  | No                                                     |
| See family document                            | If `view`              | If `view`              | If `view`           | If `view`           | If `view`                                              |
| See admin_only document                        | Yes                    | Yes                    | No                  | No                  | Yes, only if they also have `view` and `manage_family` |
| See shared document                            | Yes                    | Yes                    | If granted          | If granted          | Only if granted or otherwise allowed                   |
| Create document                                | If `create`            | If `create`            | If `create`         | No                  | Only if their role has `create`                        |
| Edit title/category or add version             | If `can_edit_document` | If `can_edit_document` | If edit rights      | No                  | No, unless they independently have edit rights         |
| Download current or previous version           | If they can view       | If they can view       | If they can view    | If they can view    | No, unless they can view                               |
| Change privacy, owners, manager, grants        | Yes                    | Yes                    | No                  | No                  | No                                                     |
| Archive                                        | Steward + `delete`     | Steward + `delete`     | No                  | No                  | No                                                     |
| See archived document                          | Steward                | Steward                | No                  | No                  | No                                                     |
| Enumerate hidden documents by search or counts | No                     | No                     | No                  | No                  | No                                                     |

Pending owner-link confirmation still withholds owner access. The UI must not treat legal ownership as access until the manager confirms it.

## Security considerations

- Mandatory verified TOTP/AAL2 remains required for every document read, RPC and Edge Function.
- Reuse `document-upload`, `document-url` and the existing RPCs.
- Do not put a service-role key in web or mobile code.
- Do not create a public bucket or client Storage policies.
- Do not display Storage paths. Upload responses currently include `path` because the signed upload needs it; keep it in memory only.
- Use 60-second download links. Treat an already issued link as valid until expiry.
- Validate type and size in the UI, then rely on the Edge Function and bucket for the real check.
- Preserve audit events. Do not add titles, file names or paths to audit metadata.
- Search, counts and filters must use RLS-visible rows only.
- No administrator visibility exception.
- Do not log file contents, signed URLs, tokens or paths.
- HEIC preview must not convert files through a third-party paid service.
- Development banners stay on. Synthetic files only.

## Testing strategy

Keep existing database, function and hosted document tests as the authorization baseline.

Add:

- Validation tests for document forms and file limits
- Web tests that list/search queries do not include hidden documents
- Web route tests that download and upload require a protected session
- UI tests that stewards see grant controls and editors do not
- Tests that previous versions remain downloadable and current-version switches do not rewrite history
- Mobile unit tests for list filtering over already-authorized rows
- A no-secrets test covering any new upload/download helpers
- Hosted development checks only if a new migration is approved

Do not run hosted tests against production. Do not upload real documents.

## Implementation stages

Do not start these until this plan is reviewed.

1. **Unlock and read path.** Documents list, detail, counts, search, filters, version history. RLS reads only.
2. **Create and upload.** Metadata create, first file upload, size/type checks, empty-document state.
3. **Versions.** New version upload, history, previous-version download, set current version.
4. **Stewardship and sharing.** Privacy, owners, manager, grants, archive.
5. **Mobile.** List, detail, upload, camera/library, preview/download, version history, sharing.
6. **Optional metadata migration.** Only if review confirms description, tags and document-level expiry/renewal are required in this phase.
7. **Hardening.** CSP/download proxy, path redaction, audit checks, hosted development verification.

Insurance, investments, calendar reminders and document-to-record links stay out of this phase.

## Missing backend capabilities

Required for the requested UI, not present today:

- Document `description`
- Document tags (`document_tags` is still only planned)
- Document-level expiry and renewal dates, if version `effective_to` is not accepted as the expiry source

Not required for a first vault UI, and should stay deferred:

- `document_relationships` to policies or assets
- Unarchive
- Orphan-upload cleanup job
- Per-family storage quota
- Calendar reminder generation

If description, tags or document-level dates are mandatory, add one new migration. Do not edit already deployed migrations. Any new table must follow the record-privacy catalogue rules if it stores family data. Tags can be document metadata with RLS through the parent document.

## Risks and unresolved questions

1. Should Phase 5 add a migration for description, tags and document-level dates, or ship the vault on existing fields first?
2. Should “expiring” use current-version `effective_to` until document-level dates exist?
3. Should documents with no uploaded file appear on the dashboard?
4. Should rejected versions be shown to the uploader?
5. Confirm web download/preview will stream through a same-origin route rather than exposing signed URLs to the browser.
6. HEIC preview support differs by browser and device. Is download-only acceptable when preview is unavailable?
7. Mobile navigation: Documents as a primary tab, or remain under More?
8. The upload start response still returns the Storage path to the authorized uploader. Is that acceptable if the UI never displays it?
9. Product milestone numbers for Documents are inconsistent across README, nav and this Phase 5 request.
10. Backup and restore are still not operationally approved. The vault UI can be built on synthetic development data, but real family documents must wait.

## Boundaries for later implementation

- Development environment only
- No production access or changes
- No real family documents
- No paid services
- No production deployment
- Do not modify existing deployed migrations
- Avoid new migrations unless review accepts them as necessary
- Do not enable insurance or investment modules

Stop after this assessment. Implementation waits for review.
