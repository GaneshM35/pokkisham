# Phase 5B web Document Vault review

**Web Document Vault.** Mobile UI was not started.

Development only. Production was not contacted. No real family documents or financial data were used. No paid services. Existing deployed migrations were not modified. CSP and record-privacy rules were not weakened. Insurance and investment modules stay locked.

## Implementation

### Upload proxy

`POST /api/documents/upload` is a same-origin multipart route.

1. The proxy requires a signed-in session. Unauthenticated API calls now return JSON 401 instead of an HTML login redirect. AAL1 API calls return JSON 403.
2. The route re-checks live TOTP/AAL2.
3. The server reads the file bytes, enforces the 20 MB limit, and sniffs PDF/JPEG/PNG/HEIC/HEIF from magic bytes.
4. It calls the existing `document-upload` Edge Function `start` with the user access token.
5. The Storage path and upload token stay on the server. The path must match `<family>/<document>/<version>` and end with the reserved version id.
6. Bytes are PUT to the signed upload URL with `x-upsert: false`.
7. The route calls `document-upload` `finish`, which re-checks authorization, reads the stored bytes, and completes or rejects the version.
8. The browser receives only `{ versionId, versionNumber }`.

Interrupted stores call `finish` so a pending version can be rejected. Storage conflicts are treated as overwrite prevention. The proxy never uses a service-role key.

Next.js `proxyClientMaxBodySize` is `22mb` so a 20 MB file plus multipart framing can reach the route.

### Web screens

Documents is unlocked in the web sidebar and mobile web nav. Investments and insurance stay unavailable.

| Route                  | Purpose                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `/documents`           | Dashboard counts, category breakdown, recent documents, expiry/renewal windows, search and filters, listing |
| `/documents/new`       | Create metadata and optionally upload the first file                                                        |
| `/documents/[id]`      | Detail, preview/download, version history, new version, steward sharing                                     |
| `/documents/[id]/edit` | Title, category, description, tags, expiry, renewal                                                         |

Dashboard expiry uses document `expires_on` / `renewal_on`, not version `effective_to`. Version effective dates remain on the version upload form.

Search, filters and counts query as the signed-in user with the active `family_id`. RLS decides which rows exist. The browser does not receive a hidden-document dump to filter.

JPEG/PNG preview uses the same-origin download route with `disposition=inline`. Other types download. Signed Storage URLs never reach page JavaScript.

### Version management

A new upload always reserves a new version through `begin_document_version`. Previous available versions stay downloadable. Editors can make an available historical version current. Finished versions are not overwritten.

### Writes

Server Actions call existing RPCs: `create_document`, `update_document`, `set_document_metadata`, `set_document_privacy`, `set_document_owners`, `set_document_manager`, `grant_record_access`, `revoke_record_access`, `archive_document`, `set_current_document_version`.

The UI hides steward controls from non-stewards and edit controls from viewers. The database remains the authority.

## Security decisions

- CSP stays `connect-src 'self'`. Browser uploads and downloads stay same-origin.
- No service-role credential in web or mobile source.
- Clients still cannot select `object_path`.
- Upload responses to the browser omit path, token and signed URL.
- Family Admin still has no private-document override. Hidden documents 404 rather than enumerate.
- Editors cannot grant access. Sharing forms appear only for stewards.
- Search wildcards in titles are escaped.
- Unauthenticated document APIs fail closed with 401 JSON.
- Audit events remain those written by the existing RPCs and download authorization.

## Tests

Added:

- Upload authorization, MFA refusal, magic-byte validation, 20 MB limit
- Interrupted upload cleanup and Storage conflict / overwrite prevention
- Upload responses that omit Storage paths and tokens
- Document form validation for tags and expiry/renewal order
- Steward vs editor UI helpers
- Filter parsing and title-search escaping
- Documents nav unlocked without enabling investments or insurance
- Existing download, CSP and metadata tests remain

`npm run check` passed:

- Prettier
- ESLint
- Typecheck
- **299** unit tests (previously 283)

Local runtime checks:

- `/documents` redirects signed-out users to login
- `POST /api/documents/upload` and the download route return `401 {"error":"Sign in first"}` with `Cache-Control: private, no-store, max-age=0`
- CSP still has `connect-src 'self'` and does not allow Supabase hosts

Hosted `test:hosted` was not run in this phase. Production was not contacted.

## Browser verification

The Cursor browser session was signed out, so the authenticated vault screens could not be clicked through. Signed-out redirects and API 401s were verified. After sign-in, the remaining checks are: create a synthetic document, upload a synthetic PDF, open detail, download, add a version, edit metadata, and confirm a second member cannot see a private record.

Mobile web viewport of the signed-in vault was not exercised for the same reason. Layout uses the existing responsive cards, wrapping filters and stacked detail panels.

## Unresolved issues

1. Authenticated browser verification of the vault screens is still needed on development with synthetic files.
2. Hosted development checks of the same-origin upload proxy were not run here.
3. HEIC/HEIF preview is download-only in the browser.
4. Phase 5A metadata migration is already applied on hosted development (`20261222100000`). This phase added no new migration.
5. Mobile Document Vault UI is out of scope and was not started.
6. Operational backup/restore is still not approved. Real family documents must wait.
7. Documents milestone numbers in `APP_MODULES` remain 6; only web availability was unlocked.

## Deployment requirements

- Development web only. Do not deploy production.
- No new database migration in Phase 5B.
- Keep `document-upload` and `document-url` deployed on development.
- Restart or rebuild the web app so `proxyClientMaxBodySize: 22mb` is active.
- Use synthetic files only.
- Do not add Supabase Storage hosts to CSP.
- Do not put a secret key in `apps/web`.

Stop after Phase 5B. Do not begin the mobile UI.
