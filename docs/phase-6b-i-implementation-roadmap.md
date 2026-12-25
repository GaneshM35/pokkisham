# 6B-I • Approval and implementation roadmap

**Equity CSV partially verified. Only the local structural reader is approved.**

6B was accepted with conditions. The owner accepted .0 through .2 and separately authorized [6B-I.R readiness remediation](phase-6b-i-readiness-remediation.md). Remediation was accepted with conditions. [6B-I.S](phase-6b-i-report-specification-verification.md) authorizes specification verification only. [P1](phase-6b-i-p1-structural-parser-report.md) implements EQ-CSV-01 structural observations only. Stop after P1. All stages below are proposals for separate review. No approval for other parsers, upload infrastructure, import schema changes, imports or 6C.

## What is known

- [Readiness](phase-6b-i-scalability-assessment.md) records signed-in interactions, Android retries, the backup preflight and local measurements. Full-history reads and mobile rendering remain scale risks.
- [Research](phase-6b-i-report-format-register.md) records public evidence and missing structural details per category. One CSV layout has fictional structural fixtures. Its financial semantics remain unresolved.
- [Design](phase-6b-i-zerodha-report-design.md) specifies shared accounting, staged review, atomic confirmation and failure recovery. [Contracts](phase-6b-i-parser-contracts.md), [reconciliation examples](phase-6b-i-reconciliation-specification.md) and [security](phase-6b-i-import-security-and-retention.md) require review.

## Decisions before implementation

1. Approve a narrow first scope and legitimate evidence source for each variant. Start with one verified Zerodha equity tradebook layout. Require verified delivery classification, fill namespace, account binding and independent proof of missing financial fields. If evidence supports only comparison, limit scope to that. No customer reports.
2. Approve the protected binding and manual alias model, execution tuple and version migration rules. Review the separate constrained restoration edge, immutable lineage and transfer exclusions. Retain reservations forever. Establish whether broker bank receipts can be routed canonically. No allocation is approved.
3. Approve worker isolation, resource ceilings, private storage, deletion service, retention and restore interactions. Preserve operational two-copy approval independently. If isolation or cleanup cannot be guaranteed, keep uploads disabled.
4. Approve snapshot/version invalidation across writers, transaction bounds, confirmation receipt semantics and staged exclusion policy. Review Android first-submit results and profile large histories on both clients before approving large workflows.

## Suggested sequence after explicit authorization

- Prove layout fingerprints and deterministic normalization against reviewed synthetic fixtures. Reject unknown schemas, missing/duplicate columns, product uncertainty, invalid prices, quantities, dates, precision and account mismatches.
- Prove authorization and quarantine before ingesting even synthetic uploads. Exercise AAL1, revoked membership, private records, Family Admin, simultaneous privacy changes, archive, storage isolation, formula injection, malformed PDF, macro and archive limits, interruption, expiry and purge failure.
- Deliver evidence-only preview with cost gaps, overlap detection, multiple fills and accounts, manual duplicates, corrected and reversed chains, dividends, split/bonus, charge scope, custody, holdings and gain discrepancies. Review screens on web and Android.
- Gate writes separately on shared-engine equivalence, both lock orders in isolated PostgreSQL, failed-row rollback, duplicate concurrent confirmations, lost responses, stale reviews, historical ownership, snapshot consistency and measured limits. Preserve existing local and hosted development regressions and deployment preflight.
- Add each further category only after its own evidence and review. No automatic restoration, inferred fee allocation, external processing, broker API or market feed. Phase 6G remains the expansion point for other brokers.

Synthetic development only until operational backup and recovery approval. No production deployment, paid service, remote push or real report is authorized by this plan.

## Evidence and scale gates within import implementation

Review CSV first, then XLSX, holdings, dividend statement, XML notes, PDF notes and other reconciliation variants independently. One qualified variant can proceed to owner review without waiting for unrelated formats. Require a separate decision on any evidence-only scope. No adapter implementation beyond the local P1 structural reader is authorized.

Carry remaining performance work into import implementation. Measure total transfer time across serial pages, full replay memory, catalogue limits, long FIFO queues, backdated changes, web rendering, physical Android scrolling and lock contention during confirmation. Compare authorized reproducible checkpoints against complete canonical replay before considering them. Test stale revisions, rollback and concurrent manual writes on synthetic data. Set approved limits from those results before enabling large confirmations. No separate scalability milestone.
