# Phase 5C.1 mobile Document Vault implementation review

**Initial mobile Document Vault.** Listing, dashboard, search and category filters, details, create, upload, camera, photo library, and secure download.

Development only. Production was not contacted. Synthetic data only. No real family documents. No paid services. Existing deployed migrations were not modified. No new Storage buckets. Web CSP was not changed. Insurance and investment modules stay locked. Phase 5C.2 was not started.

Date: 21 December 2026.

## Verdict

**Implemented for Android development testing, with conditions.**

The Android debug app completed a signed-in synthetic walkthrough against hosted development. `npm run check` passed. iOS simulator testing could not run on this machine because Xcode and `simctl` are not installed. Native iOS behaviour is therefore unverified.

## Packages added and compatibility

Installed with Expo SDK 58 so the versions match `expo ~58.1.4` and React Native `0.88.2`.

| Package                | Requested  | Installed | Role                                                       |
| ---------------------- | ---------- | --------- | ---------------------------------------------------------- |
| `expo-document-picker` | `~58.0.5`  | `58.0.5`  | Files / document providers                                 |
| `expo-file-system`     | `~58.0.18` | `58.0.18` | Cache copy, header read, upload with progress, download    |
| `expo-image-picker`    | `~58.0.10` | `58.0.10` | Camera capture and photo library                           |
| `expo-sharing`         | `~58.0.24` | `58.0.24` | Fallback when native preview cannot open a downloaded file |

Compatibility checks:

- Mobile typecheck passed.
- `npm run bundle:check -w @pokkisham/mobile` exported Android and iOS Metro bundles. That proves the JavaScript bundle, not native iOS runtime behaviour.
- Android debug build `com.anonymous.pokkisham` ran on emulator `Medium_Phone_API_36.1`.
- `app.json` adds image-picker permission copy and disables the microphone permission. iOS Files sharing stays off.
- No AsyncStorage, Storage client helpers, HEIC converter, or secret-key package was added.

## Files changed

Shared rules:

- `packages/validation/src/document-bytes.ts`
- `packages/validation/src/document-bytes.test.ts`
- `packages/validation/src/document-query.ts`
- `packages/validation/src/document-query.test.ts`
- `packages/validation/src/index.ts`
- `apps/web/src/lib/document-bytes.ts` (re-export only)
- `apps/web/src/lib/document-query.ts` (re-export only)

Mobile vault:

- `apps/mobile/package.json`
- `apps/mobile/app.json`
- `apps/mobile/App.tsx`
- `apps/mobile/src/actions.ts`
- `apps/mobile/src/navigation.tsx`
- `apps/mobile/src/document-access.ts`
- `apps/mobile/src/document-cache.ts`
- `apps/mobile/src/document-cache.test.ts`
- `apps/mobile/src/document-data.ts`
- `apps/mobile/src/document-download.ts`
- `apps/mobile/src/document-download.test.ts`
- `apps/mobile/src/document-files.tsx`
- `apps/mobile/src/document-labels.ts`
- `apps/mobile/src/document-native.ts`
- `apps/mobile/src/document-net.ts`
- `apps/mobile/src/document-secrets.ts`
- `apps/mobile/src/document-session.ts`
- `apps/mobile/src/document-summary.ts`
- `apps/mobile/src/document-upload.ts`
- `apps/mobile/src/document-upload.test.ts`
- `apps/mobile/src/screens/DocumentsHomeScreen.tsx`
- `apps/mobile/src/screens/DocumentCreateScreen.tsx`
- `apps/mobile/src/screens/DocumentDetailScreen.tsx`
- `apps/mobile/src/screens/MoreScreens.tsx`
- `vitest.config.mts`
- `package-lock.json`

This review:

- `docs/phase-5c1-mobile-implementation-review.md`

No migration, Edge Function, or Storage policy file was changed.

## Mobile architecture

Documents is a primary tab with a native stack: home, create, and detail. More no longer hosts the Documents placeholder. Investments, insurance, calendar, and reports stay locked.

Reads use the signed-in Supabase client, the active `family_id`, and existing RLS. Writes use existing RPCs: `create_document` then `set_document_metadata`. Current `memberId` comes from the active membership.

Uploads and downloads call the existing Edge Functions directly with the user access token and publishable key:

- `POST /functions/v1/document-upload` `start` / `finish`
- `POST /functions/v1/document-url`

Mobile does not use the web same-origin `/api/documents/*` proxies. There is no separate mobile document backend.

File flow:

1. Files, Photos, or Camera returns a picker URI.
2. The app copies that URI into the `pokkisham-vault` cache before reading.
3. Size and magic bytes are checked from the cache file. Only the leading bytes are read.
4. Upload PUTs the cache file with `x-upsert: false` and reports progress.
5. Download writes a cache file named by version id, then discards the signed URL.
6. JPEG/PNG preview uses the local cache file. PDF uses native preview when the OS can open it. HEIC/HEIF stays download-only when preview is unavailable.

Create can attach an optional first file. Detail can upload a first file when none exists and the caller can edit. Version history, new-version management, sharing, and metadata edit are Phase 5C.2.

## Security implementation

- The existing mobile gate still requires a verified TOTP / AAL2 session before Documents is reachable.
- Upload and download re-read assurance immediately before calling an Edge Function.
- Authorization stays with RLS, existing RPCs, `document-upload`, and `document-url`. Family membership is not treated as document access.
- Mobile uses only the publishable key. The no-secrets scan still covers `apps/mobile`.
- Storage paths, upload tokens, and signed URLs stay in memory, are never shown, and are cleared after success, failure, sign-out, and authorization failure.
- Download and upload hosts are allowlisted to the configured Supabase URL.
- Cache files are deleted when leaving detail, switching family, and signing out. Rejected oversize or wrong-type copies are deleted immediately.
- Hidden or revoked records surface as generic “not available” / “Not allowed” copy.
- Server-side finish still validates stored bytes, size, and hash. Client sniffing is only a first filter.

## Automated test results

`npm run check` passed:

- Prettier
- ESLint, including the web lint
- Workspace typecheck
- Vitest: **326** tests, **32** files

Mobile and shared vault tests cover:

| Area                         | Coverage                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------- |
| Upload authorization         | Unauthorized `start` returns `Not allowed` and leaks no path or token         |
| MFA enforcement              | Challenge / AAL1 upload and download never call the Edge Function             |
| Invalid sessions             | Signed-out upload and download fail closed                                    |
| File validation              | HTML renamed as PDF is rejected from magic bytes                              |
| File-size restrictions       | Empty files and files over 20 MB are rejected before any network call         |
| Interrupted uploads          | Failed PUT still calls `finish` and clears temporary credentials              |
| Duplicate submissions        | A second upload for the same document is refused while one is in flight       |
| Download authorization       | Unreadable versions never request `document-url`                              |
| Access revocation            | A 403 download response becomes `Not allowed` and clears the signed URL       |
| Temporary credential cleanup | Upload tokens and signed URLs are gone after success and failure              |
| Android and iOS file URIs    | `file:`, `content:`, and `ph:` URIs are accepted; cache names use version ids |

These unit tests do not exercise native pickers, camera, or the Android/iOS file systems.

## Device / simulator testing results

Environment: local Android debug app, hosted **development**, synthetic QA accounts and synthetic PDF/PNG/HTML/JPEG bytes only. Passwords and TOTP secrets are not recorded here.

### Android emulator

| Check                      | Result | Evidence                                                                                                                                                      |
| -------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password-only session      | Pass   | Owner, viewer, and admin stopped at “Confirm your authenticator”. Documents stayed locked until TOTP.                                                         |
| Dashboard                  | Pass   | Owner totals, category counts, recent documents, expiry/renewal, and missing-file count used visible records only. After later creates the owner total was 4. |
| Search                     | Pass   | Owner search `passport` listed only the passport. Dashboard counts stayed unfiltered.                                                                         |
| Category filter            | Pass   | Medical listed only the private synthetic photo.                                                                                                              |
| Listing and privacy badges | Pass   | Visible rows showed category and privacy. Hidden titles did not appear for viewer or admin.                                                                   |
| Document details           | Pass   | Metadata, owners, manager, privacy, and current-file line rendered. No Storage path, token, or signed URL appeared in the UI dump.                            |
| Files PDF upload           | Pass   | Synthetic PDF attached after magic-byte check, stored as Version 1 · 342 B, and downloaded into the Google PDF viewer.                                        |
| Photo library              | Pass   | Android selected-photos picker attached `23.png · 67 B` without a full-library grant.                                                                         |
| Camera denial              | Pass   | Don’t allow showed the camera-needed message and left Files and Photos available.                                                                             |
| Camera capture and upload  | Pass   | Emulator capture attached a 62.5 KB JPEG, saved, and previewed inline on detail.                                                                              |
| Wrong-type file            | Pass   | `qa-5c1-renamed.pdf` with HTML bytes showed “Upload a PDF, JPEG, PNG or HEIC file”.                                                                           |
| Oversize file              | Pass   | 22.02 MB PDF showed “Files can be up to 20 MB” and did not replace the already attached photo.                                                                |
| PNG download / preview     | Pass   | Owner preview of the synthetic photo downloaded a cache file named by version id and opened the system image viewer.                                          |
| Cache wipe                 | Pass   | Leaving detail and signing out removed `cache/pokkisham-vault`.                                                                                               |
| Viewer isolation           | Pass   | Viewer dashboard total was 0. Private owner titles were absent. Add document was hidden.                                                                      |
| Admin isolation            | Pass   | Admin dashboard total was 0. Search for `passport` returned no hidden title. Add document remained available because the admin role has `create`.             |

### iOS simulator

**Not run.** `xcrun simctl` is unavailable and `/Applications/Xcode.app` is not installed. The iOS Metro bundle export succeeded. That is not iOS device or simulator testing.

### Not claimed as device-tested

- iOS Files, Photos, camera, preview, or cache wipe
- HEIC/HEIF pick, upload, or download on a device
- Live network interruption during an Android upload
- Live grant revocation during an Android session
- Tablet layout
- Physical-device camera

## Outstanding issues

1. **iOS native vault is unverified.** Install Xcode and repeat the synthetic walkthrough on the iOS simulator before treating iOS as tested.
2. **HEIC/HEIF remains download-only when the OS cannot preview it.** No HEIC sample was available on the Android emulator. Unit tests cover HEIC/HEIF magic bytes.
3. **Interrupted upload and live revocation were not walked on the emulator.** Unit tests cover both. A later device pass should toggle network and revoke a grant.
4. **PDF preview depends on the OS viewer.** A valid synthetic PDF opened. An older stub PDF from earlier QA was rejected by the viewer; the app then reports that the file was downloaded but could not be previewed.
5. **Phase 5C.2 is still outstanding:** version history, new-version upload, previous-version download, metadata edit, sharing/stewardship, and the web privacy-selector stale state.
6. **Overview still shows sample financial data.** That is pre-existing work, outside this phase.
7. **Backup/restore is still not approved.** Real family documents must wait.
8. **Synthetic QA documents created in this walkthrough remain on hosted development.**
9. **`APP_MODULES` still lists Documents as milestone 6.** Mobile availability was unlocked in navigation only.

Stop after Phase 5C.1.
