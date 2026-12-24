# 6B-I.2 • Proposed import security and retention

All limits below are proposed ceilings pending measurement and approval. No upload endpoint, storage policy, cleanup job or exception is enabled.

## Authority

Require verified TOTP, current AAL2, active family membership, current investment stewardship and an active account at upload, resume, preview, evidence access, confirmation, cancellation, correction and restoration. Restrict working batches to the initiating steward. Assignment, viewer role, another family relationship and Family Admin status provide no override. Recompute access after membership, privacy, ownership, manager and archive changes. Deny stale sessions immediately on next access. Require a new review after authority changes. No cached private previews on mobile background.

Use account/family composite foreign keys, RLS on every table, SELECT-only authorized projections and audited security-definer RPCs with fixed search paths and narrow grants. Keep raw staging, object mappings and credentials server-only. Private separate quarantine with opaque server-generated paths, no public listing, public URL or direct client writes. Stream through authorized endpoints. Prevent replacement, path selection and cross-batch reuse. Workers receive one scoped object and generation, no broad database or network access. No external AI, OCR or report forwarding.

## Proposed resource budget

| Type | Raw hard cap | Additional controls                                                                                                              |
| ---- | -----------: | -------------------------------------------------------------------------------------------------------------------------------- |
| CSV  |       10 MiB | Verified encoding, delimiter and quoting only. Reject NULs, broken records and unbounded fields.                                 |
| XLSX |       10 MiB | 50 MiB expanded, 1000 entries, 50x expansion per entry and overall, no nested archives.                                          |
| XLS  |        5 MiB | Only if required. Separate reviewed legacy binary reader with bounded stream chains and record lengths. Disabled until verified. |
| XML  |        5 MiB | Research only. No DTDs, entities, external resolution or transformations. Cap decoded text at 10 MiB and nodes at 100000.        |
| PDF  |        5 MiB | 50 pages, 20 MiB decoded streams, 10000 objects, bounded recursion, text-only verified layouts.                                  |

Default deny all unverified variants. One file per batch, one active job per actor/account, 10 starts per hour per actor and 50 MiB outstanding per family. Cap at 16 sheets, 50000 rows across sheets, 128 columns, 1 million cells, 4096 characters per field, depth 32, 256 MiB worker memory, 30 CPU seconds and 90 seconds elapsed. Enforce while streaming and expanding, including shared strings and sparse dimensions. Reject overages atomically. If a sandbox cannot enforce a limit, keep the format disabled. File limits do not imply commit capacity.

Reject signature/content conflicts, path traversal, links, duplicate archive names, external XML entities, macros, formulas including cached results, embedded objects, external links, hidden ambiguous data, encryption, malformed containers and active PDF actions. Never evaluate expressions or fetch resources. Treat spreadsheet-like text as untrusted, reject formula prefixes in identifiers after whitespace/control normalization, parse signed numbers only by exact field grammar and render escaped plain text. Disable spreadsheet re-export pending injection-safe review. No passwords, PAN prompts or screenshots in diagnostics.

## Data lifetime

- Start a nonrenewable 24-hour deadline at first byte for originals, incomplete uploads, extracted text, normalized staging, issues and previews. Deny access at expiry even if cleanup is down. Revoke ordinary access on cancellation, rejection or confirmation. Invalidate worker leases. Queue purge immediately on cancellation or rejection and after receipt verification on success, subject to the absolute deadline. No cancellation once confirmation wins the batch lock. Use audited correction thereafter.
- Purge scratch files on worker exit. Sweep orphans and expired objects at least hourly with retries, deletion checks and escalation after one failed cycle. Pause new ingestion if cleanup health is unknown. Track purge receipts and reconcile storage against database state. No deletion of committed records or operational backup changes. Resolve backup inclusion, restored staging re-expiry and retention interactions before activation.
- Retain minimum protected lineage with immutable financial history including source digest, exact execution claims, normalized evidence needed to substantiate amounts, report scope, locator, versions, actor, decisions, timestamps and event links. Exclude original bytes, extraneous account identifiers and raw rows. Audit failed or cancelled work with opaque batch ID, outcome, actor, times and purge state under existing audit policy.
- Application logs and telemetry contain only opaque correlation IDs, counts, durations and allowlisted reason codes. No rows, amounts, filenames, digests, source identifiers, headers, credentials, paths or exception payloads. Present actionable errors only inside the authorized session. Test crash reporting, storage denial and cleanup failure before approval.

## 6B-I.S • Review recommendations

These limits are provisional upper bounds, not demonstrated capacity. Apply the 50000-row ceiling across the entire input including CSV. Reject any limit breach without partial posting. For initial synthetic confirmation testing propose at most 100 canonical event headers including dependent legs counted as separate headers where applicable, 1000 ledger lines, 2 seconds lock wait and 10 seconds total transaction time. Enforce the stricter bound, roll back on expiry and never silently split confirmations. Validate against realistic histories before approval. No confirmation is enabled.

After a successful commit verify the authorized receipt, input digest, accepted and excluded counts, economic event links and reconciliation controls. Then delete original bytes and staging by default. Verification failure must trigger an incident and reconciliation of the existing receipt, never a second posting. The 24-hour deadline from first byte still applies. A recoverable failed import may resume only within the same deadline. Terminal failures purge immediately through the monitored queue. Keep only protected minimal immutable financial provenance, reconciliation decisions, audit and deletion receipts.

Optional preservation requires separate retention approval and explicit owner opt-in before deletion. Use an independently authorized private Document Vault record only after verifying its audience is no broader than account authorization, including future access changes. If that cannot be guaranteed, refuse preservation. Verify the stored digest and private access, then remove the staging copy. Vault lifecycle and deletion are independent. No default archive or silent extension on transfer failure.

Confirm purge by checking object absence including temporary generations, staging rows, worker caches and orphan indexes. Retry failures with alerts and verify against inventory. Live deletion does not prove removal from historical backups. Require separately approved backup handling, restore-time tombstone checks and re-purge before restored data becomes accessible. No operational policy or retention infrastructure change here.
