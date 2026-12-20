# Phase 5A implementation review

**Document Vault backend preparation.** Web and mobile UI were not started.

Development only. Production was not contacted. No real family documents or financial data were used. No paid services. No production deployment. Existing deployed migrations were not modified. Existing security policies were not weakened.

The new migration is in the repository and covered by local PGlite tests. It has **not** been pushed to the hosted development project.

## Files changed

Added:

- `backend/supabase/migrations/20261222100000_document_metadata.sql`
- `backend/database/tests/document-metadata.test.ts`
- `apps/web/src/lib/document-file.ts`
- `apps/web/src/lib/document-file.test.ts`
- `apps/web/src/app/api/documents/versions/[versionId]/file/route.ts`
- `docs/phase-5a-implementation-review.md`

Updated:

- `packages/shared-types/src/database.ts`
- `packages/shared-types/src/index.ts`
- `docs/database-schema/conceptual-schema.md`
- `apps/web/src/lib/csp.test.ts`

Unchanged on purpose:

- All previously deployed migrations
- `document-upload` and `document-url` Edge Functions
- CSP policy in `apps/web/src/lib/csp.ts`
- Web `/documents` placeholder and mobile Documents placeholder
- Storage bucket privacy and the absence of client Storage policies

## Migration details

`20261222100000_document_metadata.sql` is additive.

On `public.documents`:

| Column        | Type     | Default | Notes                                                                 |
| ------------- | -------- | ------- | --------------------------------------------------------------------- |
| `description` | `text`   | `null`  | Trimmed. Empty becomes null. 1–2000 characters. Control chars refused |
| `tags`        | `text[]` | `'{}'`  | At most 12 tags. Each tag 1–32 characters. Case-insensitive unique    |
| `expires_on`  | `date`   | `null`  | Document expiry. Range 1900-01-01 to 2200-12-31                       |
| `renewal_on`  | `date`   | `null`  | Document renewal. Same range. Must be on or before `expires_on`       |

Existing rows receive empty metadata. Titles, privacy, owners, versions and archive state stay as they were.

`expires_on` / `renewal_on` are document dates. `document_versions.effective_from` / `effective_to` are unchanged and are not used as document expiry.

Table checks enforce the same limits as the RPC. An index on `(family_id, expires_on)` supports later “expiring” queries over non-archived rows.

Clients still have `SELECT` only on `documents`. New columns are covered by the existing table grant and by “Read documents you may view” plus the restrictive protected-session policy. Unauthorized family members cannot read the row, so they cannot read the new fields.

## API changes

Existing document RPCs were reviewed:

- `create_document` and `update_document` still create/edit title and category only. Changing their signatures was unnecessary.
- Reads of the new fields use ordinary RLS `SELECT` on `documents`. No extra read RPC is required.
- Writes of the new fields cannot go through `update_document` without mixing “leave unchanged” and “clear” semantics, so a dedicated RPC was added.

`public.set_document_metadata(p_document_id, p_description, p_tags, p_expires_on, p_renewal_on)`:

- Calls `private.require_protected_session()` (AAL2 and a live verified TOTP factor)
- Requires `private.can_edit_document` (same editors as title/category; archived documents refused)
- Uses `security definer` with `search_path = ''`
- Takes no caller-supplied user id
- Writes audit `document.metadata_updated` with the document id only
- Is executable by `authenticated` only

`create_document`, `update_document`, `begin_document_version`, download authorization and upload completion are unchanged.

TypeScript `Database` types now include the new columns and RPC.

The migration has not been applied to hosted development, so PostgREST there does not yet expose the new columns or RPC.

## Download architecture

Web CSP keeps `connect-src 'self'`, so the browser cannot fetch a Supabase signed Storage URL. Phase 5A adds a same-origin stream:

`GET /api/documents/versions/[versionId]/file`

Flow:

1. The Next.js proxy still requires a signed-in protected session for this path.
2. The route re-checks the user and live TOTP/AAL2 with `readAssurance`.
3. Version metadata is read as the user through RLS (`mime_type`, `original_filename`, `status`). `object_path` is not selected.
4. The route calls the existing `document-url` Edge Function with the user’s access token.
5. `document-url` still calls `authorize_document_download`, which enforces view rights, AAL2 and a verified factor, and writes `document.downloaded`.
6. The 60-second signed URL is fetched **on the server**. The response body is streamed to the browser.
7. The browser receives `Content-Type`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store, max-age=0`.
8. Signed URLs are accepted only when they match the configured Supabase host.

The signed URL and object path are not copied into the response body, `Location` header or error JSON. Authorization failures return 401/403. Expired or failed Storage fetches return 502 with a generic message.

CSP was not changed.

This route is backend plumbing. No Documents UI calls it yet.

## Upload/CSP findings

Direct browser uploads are **not** compatible with the current web CSP.

The existing upload flow is:

1. Browser `POST` `document-upload` `start`
2. Browser `PUT`/`POST` the file to a signed Storage URL
3. Browser `POST` `document-upload` `finish`

On web, step 1 and 3 are blocked by `connect-src 'self'`. Step 2 is blocked because the signed URL is on the Supabase Storage host. Weakening CSP to allow those hosts would reverse the current “browser never talks to Supabase” rule.

`document-upload` `start` still returns `path` and an upload token to the authorized caller. That is acceptable for a trusted server hop. It is not acceptable to put that path or token into browser JavaScript.

**Proposed web architecture (not implemented in 5A):** a same-origin upload proxy.

- `POST /api/documents/upload` (multipart) on the Next.js server
- Authenticate the user and require AAL2 plus a live verified TOTP factor
- Call `document-upload` `start` with the user session
- Upload the bytes server-side to the one-time signed URL
- Call `document-upload` `finish` with the user session
- Return only `versionId` / `versionNumber` to the browser
- Never return the Storage path, upload token, signed URL or service-role key
- Keep the 20 MB and PDF/JPEG/PNG/HEIC limits
- Do not add client Storage policies

Mobile can keep calling the Edge Functions with the user session, because it is not bound by the web CSP. It still must not log or display the path.

No upload proxy was implemented in this phase. No insecure workaround was added. CSP was not weakened. Service-role credentials were not added to the apps.

## Security analysis

Preserved:

- Mandatory verified TOTP/AAL2 on document reads, RPCs and Edge Functions
- Record-level privacy, steward sharing and the Family Admin private-document rule
- Private bucket, no client Storage policies
- Clients cannot select `document_versions.object_path`
- Audit of downloads through `authorize_document_download`
- No service-role key in web or mobile source

Added:

- Metadata confidentiality through existing document RLS
- Metadata writes only through an MFA-gated, permission-checked RPC
- Same-origin download streaming so browser script never sees a signed URL

Residual risks:

- The download route holds the signed URL in server memory for up to 60 seconds. That is required to fetch the bytes. It must not be logged.
- `getSession()` supplies the access token after `readAssurance()` has verified the user. The Edge Function verifies that token again.
- Hosted development does not yet have the new migration, so live PostgREST/RLS for the new columns is unverified.
- Web upload remains blocked until the same-origin proxy exists.
- Backup/DR is still not operationally approved. Real family documents must wait.

## Tests and results

Added coverage:

- Authorized metadata read/write
- Unauthorized metadata read/write, including Family Admin on a private document
- Shared-document metadata hidden until a grant exists
- Archived documents refuse metadata writes
- Description, tag, expiry and renewal validation
- Document expiry independent of version `effective_to`
- MFA refusal for metadata reads and writes
- `set_document_metadata` has no user-id argument
- Authenticated clients still cannot select `object_path`
- Download authorization, MFA, signed-URL/path non-disclosure, streaming failures and cache headers
- CSP still `connect-src 'self'` and download path is same-origin

`npm run check` passed:

- Prettier
- ESLint
- Typecheck, including Next.js route typegen
- **283** unit tests (previously 259)

Hosted tests were not run. Production was not contacted. The new migration was not pushed.

## Outstanding issues

1. Push `20261222100000_document_metadata.sql` to **development only** after review, then regenerate or re-check types if needed.
2. Implement the same-origin web upload proxy before any web upload UI.
3. Hosted development checks for metadata RLS/RPC and the download route, synthetic files only.
4. Web and mobile Document Vault UI, still not started.
5. Align Documents milestone numbering in README/nav with this Phase 5 work.
6. Operational backup/restore remains unapproved for real documents.

Stop after Phase 5A. Do not start the web or mobile UI until this review is accepted.
