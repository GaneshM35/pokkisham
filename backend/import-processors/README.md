# Import processors

Placeholder. Statement imports (manual CSV first, then Zerodha and other brokers in
Milestone 8) will live here.

Design constraints decided now:

- Imports create an `import_batch` with its source file in private storage; every created
  transaction references the batch so an import can be reviewed and rolled back.
- Parsing is deterministic and idempotent — re-importing the same file must not duplicate
  transactions (dedupe on broker trade ID or a stable content hash).
- Files are untrusted: enforce size limits, validate with schemas from
  `@pokkisham/validation`, and never log row contents.
- No broker API integrations until explicitly approved.
