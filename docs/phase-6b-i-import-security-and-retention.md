# 6B-I.2 • Proposed import security and retention

All limits below are proposed ceilings pending measurement and approval. No upload endpoint, storage policy, cleanup job or exception is enabled.

## Authority

Require verified TOTP, current AAL2, active family membership, current investment stewardship and an active account at upload, resume, preview, evidence access, confirmation, cancellation, correction and restoration. Restrict working batches to the initiating steward. Assignment, viewer role, another family relationship and Family Admin status provide no override. Recompute access after membership, privacy, ownership, manager and archive changes. Deny stale sessions immediately on next access. Require a new review after authority changes. No cached private previews on mobile background.

Use account/family composite foreign keys, RLS on every table, SELECT-only authorized projections and audited security-definer RPCs with fixed search paths and narrow grants. Keep raw staging, object mappings and credentials server-only. Private separate quarantine with opaque server-generated paths, no public listing, public URL or direct client writes. Stream through authorized endpoints. Prevent replacement, path selection and cross-batch reuse. Workers receive one scoped object and generation, no broad database or network access. No external AI, OCR or report forwarding.

## Proposed resource budget

| Type | Raw hard cap | Additional controls                                                                                            |
| ---- | -----------: | -------------------------------------------------------------------------------------------------------------- |
| CSV  |       10 MiB | Verified encoding, delimiter and quoting only. Reject NULs, broken records and unbounded fields.               |
| XLSX |       10 MiB | 50 MiB expanded, 1000 entries, 50x expansion per entry and overall, no nested archives.                        |
| XLS  |        5 MiB | Separate reviewed legacy binary reader with bounded stream chains and record lengths. Disabled until verified. |
| PDF  |        5 MiB | 50 pages, 20 MiB decoded streams, 10000 objects, bounded recursion, text-only verified layouts.                |

Default deny all unverified variants. One file per batch, one active job per actor/account, 10 starts per hour per actor and 50 MiB outstanding per family. Cap at 16 sheets, 50000 rows across sheets, 128 columns, 1 million cells, 4096 characters per field, depth 32, 256 MiB worker memory, 30 CPU seconds and 90 seconds elapsed. Enforce while streaming and expanding, including shared strings and sparse dimensions. Reject overages atomically. If a sandbox cannot enforce a limit, keep the format disabled. File limits do not imply commit capacity.

Reject signature/content conflicts, path traversal, links, duplicate archive names, external XML entities, macros, formulas including cached results, embedded objects, external links, hidden ambiguous data, encryption, malformed containers and active PDF actions. Never evaluate expressions or fetch resources. Treat spreadsheet-like text as untrusted, reject formula prefixes in identifiers after whitespace/control normalization, parse signed numbers only by exact field grammar and render escaped plain text. Disable spreadsheet re-export pending injection-safe review. No passwords, PAN prompts or screenshots in diagnostics.

## Data lifetime

- Start a nonrenewable 24-hour deadline at first byte for originals, incomplete uploads, extracted text, normalized staging, issues and previews. Deny access at expiry even if cleanup is down. On cancellation, rejection or successful confirmation revoke access immediately, invalidate worker leases and queue purge. No cancellation once confirmation wins the batch lock. Use audited correction thereafter.
- Purge scratch files on worker exit. Sweep orphans and expired objects at least hourly with retries, deletion checks and escalation after one failed cycle. Pause new ingestion if cleanup health is unknown. Track purge receipts and reconcile storage against database state. No deletion of committed records or operational backup changes. Resolve backup inclusion, restored staging re-expiry and retention interactions before activation.
- Retain minimum protected lineage with immutable financial history including source digest, exact execution claims, normalized evidence needed to substantiate amounts, report scope, locator, versions, actor, decisions, timestamps and event links. Exclude original bytes, extraneous account identifiers and raw rows. Audit failed or cancelled work with opaque batch ID, outcome, actor, times and purge state under existing audit policy.
- Application logs and telemetry contain only opaque correlation IDs, counts, durations and allowlisted reason codes. No rows, amounts, filenames, digests, source identifiers, headers, credentials, paths or exception payloads. Present actionable errors only inside the authorized session. Test crash reporting, storage denial and cleanup failure before approval.
