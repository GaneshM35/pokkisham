# Phase 6B implementation contracts

23 December 2026. Foundation accepted through f893afb. Synthetic development only.

1. Verify existing ledger, replay and authorization tests before changes. Use forward migrations after 20261224200000. Keep exact decimal strings and shared replay. Account visibility includes authorized records only.
2. INR delivery equity and listed ETF only. Dated NSE and BSE listings share an instrument. Family-created reference data stays in the family, separate from operator curation. Never publish account holdings or fetch prices.
3. Reuse post_investment_event and paired transfer RPCs. Explicit gross plus classified charges on purchases, gross less charges on sales. Count each cash leg once. Preserve original retry payload, all execution aliases, immutable correction history and unknown basis. No inferred allocation.
4. Record gross dividend and deductions with one net receipt. A fully reinvested distribution uses one atomic header per the calculation specification. A separate discretionary purchase uses available cash and its own reference. Paid rights add cost. Exact splits scale open lots, bonus creates dated zero-cost children. Reject fractional entitlements and unsupported actions. Block changes that invalidate dependent history.
5. Same-day private override then statement then family price. Otherwise latest earlier usable observation with date and stale flag. Missing price or cost stays incomplete. Never sum statement totals with derived holdings.
6. Web and Android must expose visible accounts, management and sharing, ownership, instrument selection, posting, action history, corrections, reversals and manual prices. Separate cash, cost, value, realized and unrealized results, income and charges. Label scope and provenance. No net worth or performance projection.
7. Validate successful and denied database operations, replay with fees, actions, sales and transfers, idempotency, missing information, RLS and AAL2. Retain both remediation suites. Verify application builds, local checks, development schema and hosted tests. Record untested surfaces.
8. Preserve decisions 21–23. Future approved evidence attaches to the same event IDs. Reversed executions require explicit audited restoration. No parser, feed, tax reporting or Phase 6C changes. Stop after 6B.9.

Baseline on 23 December 2026 passed 47 investment and catalogue checks.
