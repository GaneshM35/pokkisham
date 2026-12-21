# Phase 5B final QA report

**Web Document Vault.** Signed-in browser verification, authorization, API security, and regression.

Development only. Production was not contacted. No production deployment. Synthetic data only. No real family documents. No paid services. Mobile UI was not started. Existing deployed migrations were not modified. Security rules were not weakened.

Date: 20 December 2026.

## Verdict

**PASS WITH CONDITIONS**

The signed-in vault walkthrough, authorization checks, browser/API security checks, `npm run check`, and hosted development tests all passed. Remaining conditions are listed under unresolved issues. Real family documents must still wait.

## Scope and boundaries

| Item        | Result                                                                  |
| ----------- | ----------------------------------------------------------------------- |
| Environment | Local web app at `http://localhost:3000` against hosted **development** |
| Data        | Synthetic QA accounts and synthetic PDF/PNG bytes only                  |
| Production  | Not contacted. No production deploy.                                    |
| Migrations  | None deployed or edited during this QA                                  |
| Mobile UI   | Not started                                                             |

QA identities (synthetic, `@example.com`): owner, admin, editor, viewer on Family A (`E2E a5364501 QA Family`); outsider owner on Family B (`E2E a5364501 QA Other`). Passwords and TOTP secrets are not recorded here.

Synthetic records created:

- `QA synthetic passport a5364501` (later edited), private then shared, PDF version 1 and renewed PDF version 2
- `QA synthetic photo a5364501`, private PNG

## Task 1 — Hosted migration status

Command: `npm run db:status -- --target development`

| Check                                  | Result                                                    |
| -------------------------------------- | --------------------------------------------------------- |
| Target                                 | DEVELOPMENT, project `twtz…hqn`                           |
| `20261222100000_document_metadata.sql` | **Applied**. Local and remote both list `20261222100000`. |
| Deploy during QA                       | None. Nothing was pushed.                                 |
| Production                             | Not contacted.                                            |

The CLI labels the linked project branch “production”. That is Supabase’s name for the project’s default branch. The explicit target was development. See `docs/operations/environments.md`.

The Phase 5A review still says the metadata migration had not been pushed. That statement is stale. Current hosted development includes the migration, and the browser saved description, tags, expiry, and renewal dates.

## Task 2 — Signed-in browser walkthrough

Signed in as the synthetic owner after password + TOTP. Password-only access was refused (see Task 3).

| Check                      | Result | Evidence                                                                                                                                                                                                                                      |
| -------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard                  | Pass   | Family overview loads after MFA. Documents dashboard counts, categories, recent list, and expiry/renewal windows use visible records only.                                                                                                    |
| Document listing           | Pass   | Owner list showed both synthetic records. Viewer/admin/editor/outsider lists hid records they were not allowed to see.                                                                                                                        |
| Search and filtering       | Pass   | Unmatched title search: `0 visible records`. `q=passport&category=identity&privacy=private`: 1 match. `category=insurance`: 0 matches. Dashboard counts stayed unfiltered, as designed.                                                       |
| Document creation          | Pass   | Add document opened `/documents/new`. Private identity record saved with metadata.                                                                                                                                                            |
| PDF upload                 | Pass   | First file `qa-a5364501-passport.pdf` stored as Version 1. Detail showed `Version 1 · qa-a5364501-passport.pdf`.                                                                                                                              |
| Image upload               | Pass   | PNG `qa-a5364501-photo.png` stored. Inline preview used `/api/documents/versions/<id>/file?disposition=inline`. Image loaded (`naturalWidth` 1).                                                                                              |
| Metadata editing           | Pass   | Title, description, and tags updated. Detail showed edited title, “Synthetic QA identity record, edited…”, and tags `qa · identity · edited`.                                                                                                 |
| Download and preview       | Pass   | PDF download returned the synthetic bytes. PNG preview used same-origin inline disposition.                                                                                                                                                   |
| Version renewal            | Pass   | Second PDF uploaded as current Version 2 with label “Renewed synthetic copy”.                                                                                                                                                                 |
| Previous version access    | Pass   | Version 1 remained downloadable after renewal. Bytes still matched the original synthetic PDF.                                                                                                                                                |
| Sharing                    | Pass   | Privacy changed to shared. Viewer granted view. Later editor granted edit.                                                                                                                                                                    |
| Revocation                 | Pass   | Viewer grant revoked. Viewer then saw 0 documents; direct passport URL returned 404 without title or description.                                                                                                                             |
| Expiry and renewal display | Pass   | Passport expiry `10 Jan 2027` and renewal `1 Jan 2027` appeared on detail, listing, and dashboard windows. Photo dates `1 Jun 2028` / `1 May 2028` displayed on detail. Dashboard “Expiring soon” / “Renewal soon” counted the passport only. |
| Responsive layouts         | Pass   | Desktop 1280×800 used the sidebar. Phone 390×844 used stacked cards and bottom nav. Detail and dashboard remained usable.                                                                                                                     |

Screens observed during the walkthrough:

- Documents dashboard, desktop: sidebar, Total 2, category counts, recent synthetic titles.
- Documents dashboard, phone: Total 2, Missing file 0, Expiring soon 1, Renewal soon 1.
- Passport detail, phone: shared badge, edited description and tags.
- Image detail: medical/private badges, expiry and renewal dates.

Add document navigation from `/documents` succeeded on retest. An earlier click in the same session appeared not to navigate immediately; a later click reached `/documents/new`.

## Task 3 — Authorization

Separate synthetic identities, TOTP required.

| Check                                        | Result | Evidence                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private document isolation                   | Pass   | Photo stayed private. Viewer, editor, and admin received 404 on the photo URL with no title or description.                                                                                                                                                                                                                     |
| Explicit sharing                             | Pass   | After the owner granted view, the viewer saw only the shared passport, could download it, and had no edit/share/upload controls.                                                                                                                                                                                                |
| Immediate revocation                         | Pass   | After revoke, viewer list total was 0. Passport page 404. Download `403 {"error":"Not allowed"}`.                                                                                                                                                                                                                               |
| Admin has no automatic private-record access | Pass   | Family admin documents total was 0. Passport and photo URLs 404. Downloads 403.                                                                                                                                                                                                                                                 |
| Cross-family isolation                       | Pass   | Outsider workspace was Family B. Family A titles did not appear. Direct Family A URLs 404. Download 403. Owner/manager filters listed only the outsider.                                                                                                                                                                        |
| Editor cannot expand permissions             | Pass   | Editor with an edit grant could open detail and `/edit`, upload a new version, and make a version current. Privacy, grant, and revoke controls were absent. Before the grant, the editor could not open the shared passport (404). Hosted test `refuses grants from an editor, a Family Admin, and another family` also passed. |
| MFA/AAL2 enforcement                         | Pass   | Password-only viewer session: `/documents` redirected to `/mfa?next=%2Fdocuments`. Upload and download APIs returned `403 {"error":"Confirm your authenticator to continue"}`. Family records appeared only after TOTP.                                                                                                         |

## Task 4 — API and browser security

| Check                                                     | Result | Evidence                                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signed-out requests                                       | Pass   | `/documents` and a document URL redirected to `/login?next=…`. Upload and download APIs returned `401 {"error":"Sign in first"}`.                                                                                                                         |
| Storage paths never reach browser JavaScript              | Pass   | Owner document HTML and download hrefs contained only same-origin `/api/documents/versions/<id>/file` paths. No `<family>/<document>/<version>` object path.                                                                                              |
| Upload tokens never reach browser JavaScript              | Pass   | Page HTML and 18 loaded scripts contained no upload token, `upload/sign`, or Storage host. Upload response observed by the UI is version id/number only.                                                                                                  |
| Service-role credentials never reach browser JavaScript   | Pass   | No `service_role` / secret-key strings in page HTML or loaded scripts. `apps/web` source mentions those names only in the no-secrets test.                                                                                                                |
| No signed Storage URL leakage                             | Pass   | Download responses were same-origin PDF/PNG bytes. Headers and bodies had no `object/sign`, `token=`, or `/storage/v1/`. CSP `connect-src 'self'` keeps the browser off Storage hosts.                                                                    |
| CSP remains unchanged                                     | Pass   | Policy still includes `connect-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`. Development still adds `'unsafe-eval'` as already defined in `apps/web/src/lib/csp.ts`. No Supabase host was added.                                            |
| Download cache-control                                    | Pass   | Authorized downloads: `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`. Signed-out and AAL1 API errors used the same cache-control.                                                                   |
| Unauthorized requests do not reveal existence or metadata | Pass   | Hidden and missing document pages both 404 with no title or description. Hidden and missing file downloads both `403 {"error":"Not allowed"}`. Search for the private photo title returned no photo while the viewer could still see the shared passport. |

## Task 5 — Regression

| Command               | Result                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`       | Pass. Prettier, ESLint, typecheck, **299** unit tests.                                                                             |
| `npm run test:hosted` | Pass. Development only. **41** tests, 4 files, about 190s. Includes schema match, MFA, document storage, and hosted authorization. |

No test was skipped or weakened.

## Failed tests

None.

## Security findings

No security failure was found in this QA.

Confirmed:

- RLS and steward rules still hide private records from admin, editor, viewer-without-grant, and the other family.
- Revocation takes effect immediately for new page and download requests.
- Browser uploads and downloads stay same-origin.
- Unauthorized callers learn neither existence nor metadata.

## Unresolved issues

1. **Privacy selector can stay stale after an in-place save.** After changing privacy to shared, the heading updated, but the “Who can see this” select still showed Private until reload. Cause: `PrivacyForm` uses `defaultValue={privacy}`. Authorization was correct. This is a UI consistency issue.
2. **HEIC/HEIF preview remains download-only.** JPEG/PNG preview works. Documented in the Phase 5B review.
3. **Family overview still uses sample financial data.** Documents dashboard uses live visible records. Overview sample data is pre-existing Milestone 2/3 work, not a vault authorization failure.
4. **Phase 5A review text is stale** about the metadata migration not being pushed. Hosted development currently has `20261222100000`.
5. **Operational backup/restore is still not approved.** Real family documents must wait.
6. **Mobile Document Vault UI was not started**, per scope.
7. **Synthetic QA logins and documents remain on hosted development.** Hosted tests delete their own logins; this QA run left its synthetic families and document rows in place.
8. **Documents milestone numbers in `APP_MODULES` remain 6.** Only web availability was unlocked.

## Conditions for PASS WITH CONDITIONS

- Treat the stale privacy select as a follow-up UI fix, not a security bypass.
- Keep HEIC/HEIF download-only unless a later preview path is added without leaking Storage URLs.
- Do not enter real family documents until backup/restore is approved.
- Do not start the mobile vault UI in this phase.
- Do not deploy production.

Stop after QA.
