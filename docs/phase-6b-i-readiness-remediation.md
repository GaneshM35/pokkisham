# Phase 6B-I.R • Import readiness remediation

Approved scope is broker-independent readiness only. Preserve 50f9761, 77f613d and 8a238db. No upload, parser, restoration or Phase 6C implementation.

## Android save investigation

The old catch-all obscured local validation, server refusals and uncertain network outcomes. The application now separates required fields, permission and session errors, duplicate records and unconfirmed outcomes using safe messages. Unknown outcomes refresh the authorized view before another submission. There is no automatic write retry. A synchronous in-flight guard complements button disabling. Confirmed writes and refresh failures have separate messages. Financial requests retain the canonical idempotency keys and execution registry.

The shared form suite passed three tests including simulated failures and RPC call counts. This verifies classification, not the cause of the earlier observed failures.
