# Phase 6 implementation roadmap

**Approved foundation plan.** Current status lives in [the development roadmap](development-roadmap.md).

Read [`docs/phase-6-investment-architecture-assessment.md`](phase-6-investment-architecture-assessment.md) before any Phase 6 coding. User approval of the decision register is required first.

## Revision history

| Date             | Change                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 22 December 2026 | Initial 6A–6G roadmap                                                                                                                                                    |
| 22 December 2026 | Final revision. 6A now includes holding ownership, event lines, cash, transfer lineage and accounting-contract tests. Full XIRR remains 6D. Migration-safety rules added |

Phase descriptions below capture the approved baseline.

Common rules for every later phase:

- development target only: `twtznzcaqaihjwlwyhqn`
- production untouched
- synthetic data only
- AAL2, RLS, SELECT-only clients, audited RPCs
- Family Admin has no private-record override
- beneficial ownership does not grant access
- no paid market-data service without approval
- no real family data while the backup gate remains
- `npm run check` locally; `npm run test:hosted` only against development
- iOS is not claimed unless actually tested
- additive migrations where possible
- migration verification against the explicit development target
- forward-recovery plan if a migration fails; no destructive rollback of financial history
- backup readiness check before any hosted development push
- no destructive schema change without separate approval
- operational two-copy backup gate unchanged

---

## Phase 6A — Foundation

- **Status:** COMPLETED WITH CONDITIONS. [Evidence](phase-6a-implementation-report.md)
- **Objectives:** Account and ownership architecture; instrument foundation; event headers and lines; opening positions; cash-ledger semantics; transfer and lot-lineage foundation; RLS and audited RPCs; accounting calculation contracts and tests; migration safety
- **Dependencies:** Explicit user approval of the revised decision register
- **Database:** 6A tables in the data dictionary. No holdings-as-truth columns. Effective-dated account owners and holding owners. Account-scoped idempotency
- **Backend:** Create/archive account; set legal owners, holders, manager; set beneficial owners; post, reverse and replace events; opening positions; same-family transfers
- **Shared logic:** Quantity, cash, WAC cost, incomplete-cost and incomplete-price states, transfer quantity conservation, reversal rebuild. No full XIRR product
- **Web:** Do not unlock Investments until authorized live screens exist. A steward-only foundation screen only if later approved
- **Mobile:** Same as web
- **Security:** Private by default. AAL1 denied. Cross-family denial. Pending owner-link confirmation. Portfolio and beneficial ownership cannot leak access
- **Tests:** The eight conceptual authorization cases; share-period totals; reversal; idempotency; transfer conservation; unknown cost not stored as zero; Family Admin isolation
- **Acceptance:** Synthetic accounts and events can be posted and read only by authorized members. Quantity, cash and WAC cost can be derived. Sample overview figures stay labelled
- **Risks:** Treating account owners as holding owners; editable balances; missing transfer lineage
- **Approval gates:** Architecture approval. No paid service. No production change. Backup gate unchanged
- **Migration safety:** Additive 6A migration; verify RLS and grants; hosted tests only on development; if apply fails, stop and recover forward with a new additive fix

## Phase 6B — Indian equities

- **Status:** [Completed with conditions](phase-6b-implementation-report.md) after acceptance of both foundation remediations. Preserve [decision 21](phase-6b-i-zerodha-report-design.md) in transactions, identity, evidence and both UIs. Stop after 6B.
- **Objectives:** NSE/BSE stocks and ETFs, corporate actions, family manual prices, dividends and income
- **Dependencies:** 6A
- **Database:** Corporate-action definitions; income and withholding lines already supported by 6A line kinds
- **Backend:** Equity postings; idempotent corporate-action application; family manual price entry
- **Web:** Holdings and event list for visible accounts
- **Mobile:** Matching Android screens. iOS unverified unless tested
- **Security:** Prices reveal no holdings. Private demat stays hidden from Family Admin
- **Tests:** Split is not a buy; bonus creates child lots; duplicate corporate action rejected; missing price leaves value incomplete
- **Acceptance:** A synthetic demat can show quantity, WAC cost and optional manual value
- **Risks:** Scraping exchange sites; treating bonus as income
- **Approval gates:** Any exchange or vendor data licence
- **Migration safety:** Additive only; no rewrite of 6A event history

## Phase 6B-I — Zerodha Report Import and Reconciliation

**BLOCKED** pending explicit approval of scope and parser contracts. Follow the [permanent file ingestion requirement](phase-6b-i-zerodha-report-design.md). No Kite dependency. Phase 6G extends this adapter architecture.

## Phase 6C — Mutual funds

- **Status:** NOT STARTED
- **Objectives:** Schemes, folios, SIP, switches, redemption, IDCW, family manual NAV
- **Dependencies:** 6A, 6B, 6B-I and explicit approval
- **Database:** `mutual_fund_schemes`, `sip_plans`
- **Backend:** Scheme identity by AMFI code and ISIN; switch as one header with lines; IDCW payout and reinvestment
- **Web:** Fund holdings, SIP list, event history
- **Mobile:** Matching Android screens
- **Security:** Folio identifiers stay on the private account
- **Tests:** Direct and regular remain distinct; name-only match rejected; reinvestment does not double-count
- **Acceptance:** A synthetic folio can be valued from units and a manual NAV
- **Risks:** AMFI terms; scheme mergers
- **Approval gates:** Any automated AMFI download or paid NAV feed
- **Migration safety:** Additive scheme tables; existing events remain readable

## Phase 6D — Performance

- **Status:** NOT STARTED
- **Objectives:** Full derived holdings, WAC P&L, XIRR, currency reporting, member and family exposure, dashboard integration
- **Dependencies:** 6A contracts; 6B and 6C event types preferred
- **Database:** Optional derived caches with watermarks; optional portfolios
- **Backend:** Shared engine only. Boundary-specific XIRR. Always scope totals to visible accounts
- **Web:** Investment dashboard; replace sample investment cards only with authorized live figures
- **Mobile:** Same shared figures
- **Security:** Snapshot from RLS-visible accounts only
- **Tests:** Deposit is not profit; paid-out versus retained income; missing price blocks XIRR; multiple roots; member beneficial shares add back; hidden account excluded
- **Acceptance:** Synthetic family shows labelled live investment totals
- **Risks:** Labelling absolute return as XIRR; definer views
- **Approval gates:** None beyond architecture approval unless new infrastructure is proposed
- **Migration safety:** Cache tables optional and rebuildable; dropping a cache is allowed only if it stores no source facts

## Phase 6E — International investments

- **Status:** NOT STARTED
- **Objectives:** US equities, USD events, historical FX, INR reporting
- **Dependencies:** 6A FX storage; 6D reporting
- **Database:** Family FX rows already proposed in 6A; 6E uses them in reporting
- **Backend:** Reject implicit conversion; incomplete reporting figures when a rate is missing
- **Web:** USD holdings and INR views
- **Mobile:** Matching screens
- **Security:** Same account privacy
- **Tests:** Today’s rate does not rewrite old cost; missing FX; local versus FX contribution
- **Acceptance:** A synthetic USD holding reports local and INR figures separately
- **Risks:** FBIL or US quote licensing
- **Approval gates:** Any licensed FX or US market-data feed
- **Migration safety:** Additive; original USD amounts remain stored

## Phase 6F — Other investments

- **Status:** NOT STARTED
- **Objectives:** PPF, NPS, FDs, bonds, government securities, digital gold, physical gold, SGB
- **Dependencies:** 6A events, valuations, maturity reminders
- **Database:** Account kinds and product metadata. Contribution, interest, maturity, valuation events
- **Backend:** Product validation on the same ledger
- **Web:** Product screens and maturity dates
- **Mobile:** Matching screens
- **Security:** Maturity reminders follow account visibility and do not change the holding when completed
- **Tests:** FD interest is income; gold quantity in grams; SGB coupon versus gold value; PPF contribution is invested capital
- **Acceptance:** Each supported product can be recorded with synthetic events and an explicit valuation
- **Risks:** Product tax treatments differ
- **Approval gates:** Paid price sources for gold or bonds
- **Migration safety:** Additive metadata; no destructive product-table split

## Phase 6G — Additional broker adapters and broader imports

- **Status:** NOT STARTED
- **Objectives:** Extend the 6B-I pipeline to additional brokers and products
- **Dependencies:** Reviewed 6B-I adapter pipeline and later product events
- **Database:** Import batches, rows, reconciliation items
- **Backend:** Atomic confirm; duplicate detection; no silent overwrite
- **Web:** Import wizard
- **Mobile:** Upload and review, or web-first if needed
- **Security:** Private files, AAL2, audit without statement contents
- **Tests:** Re-import creates no duplicates; failed confirm writes nothing; Family Admin cannot read another member’s import
- **Acceptance:** A synthetic CSV can be previewed and confirmed once
- **Risks:** Parser drift; password-protected CAS files
- **Approval gates:** Real statements remain blocked by the backup gate. Paid broker APIs need approval
- **Migration safety:** Staging tables additive; confirmed events use the same immutable posting path

---

## Suggested later work, not in 6A–6G

- tax reports and configurable holding-period tables
- licensed end-of-day prices
- live overview net worth after liabilities exist
- iOS verification
- production deployment

## Stop point

Phase 6B approved 23 December 2026. Stop after 6B. Proceed to 6B-I only after explicit approval of scope and versioned parser contracts. 6C requires separate approval.
