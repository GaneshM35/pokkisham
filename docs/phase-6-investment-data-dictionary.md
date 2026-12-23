# Phase 6 investment data dictionary

**Design baseline.** See the [6A implementation report](phase-6a-implementation-report.md) and migrations for deployed columns, client access and current restrictions.

This dictionary supports [`docs/phase-6-investment-architecture-assessment.md`](phase-6-investment-architecture-assessment.md). It is not a migration and must not be applied.

## Revision history

| Date             | Change                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 22 December 2026 | Initial proposed dictionary                                                                                                                    |
| 22 December 2026 | Final revision. Added holding beneficial owners, event lines, cash lines, lot lineage, family-scoped manual prices, and 6A versus later tables |

Common conventions, unless a table says otherwise:

- primary key `id uuid`
- family tables have `family_id uuid not null` and `unique (id, family_id)`
- people references use `(member_id, family_id)`
- money uses `numeric(20, 4)` plus `char(3)` currency
- quantities and unit prices use `numeric(24, 8)`
- calendar facts use `date`
- clients receive `SELECT` only
- writes use audited `security definer` RPCs
- RLS is enabled; restrictive AAL2 applies
- family child rows use composite FKs to the parent `(id, family_id)`
- history is ended or reversed, never deleted

Privacy classes:

- **catalogue:** no family amounts
- **family-financial:** inherited from the account
- **derived:** rebuildable, same visibility as the account

RLS shorthand:

- **account-visible:** `private.can_view_record` on the parent account
- **catalogue-read:** authenticated AAL2, no family quantities

---

## Phase 6A tables

### `institutions`

| Item            | Proposal                                         |
| --------------- | ------------------------------------------------ |
| Purpose         | Broker, AMC, bank or DP used by one family       |
| Family scope    | Yes. Family-created names stay inside the family |
| PK              | `id`                                             |
| Source of truth | Yes, for names only                              |
| Privacy         | Family catalogue. No balances                    |
| RLS             | Active family membership and AAL2                |
| Write           | Audited RPC                                      |
| History         | Never deleted; unused rows may be archived       |
| Phase           | 6A                                               |

| Field       | Type | Notes                                         |
| ----------- | ---- | --------------------------------------------- |
| `family_id` | uuid | Required                                      |
| `name`      | text |                                               |
| `kind`      | text | `broker`, `amc`, `bank`, `dp`, `rta`, `other` |

Constraints: unique `(family_id, lower(name), kind)`. Indexes: `(family_id, kind)`.

### `instruments`

| Item            | Proposal                                             |
| --------------- | ---------------------------------------------------- |
| Purpose         | One economic security or product                     |
| Family scope    | No                                                   |
| PK              | `id`                                                 |
| Source of truth | Yes, for identity                                    |
| Privacy         | Catalogue                                            |
| RLS             | Catalogue-read                                       |
| Write           | Audited RPC. First release is manual catalogue entry |
| History         | Status changes; no delete if referenced              |
| Phase           | 6A foundation; schemes in 6C                         |

| Field                     | Type    | Notes                                                                            |
| ------------------------- | ------- | -------------------------------------------------------------------------------- |
| `name`                    | text    | Display only                                                                     |
| `asset_class`             | text    | Existing classes; later `sovereign_gold_bond`                                    |
| `instrument_kind`         | text    | `equity`, `etf`, `mutual_fund`, `bond`, `deposit`, `gold`, `retirement`, `other` |
| `trading_currency`        | char(3) | ISO code                                                                         |
| `status`                  | text    | `active`, `matured`, `delisted`, `merged`                                        |
| `successor_instrument_id` | uuid    | Nullable FK                                                                      |

Indexes: `(asset_class, status)`.

### `instrument_identifiers`

| Item            | Proposal                                      |
| --------------- | --------------------------------------------- |
| Purpose         | ISIN, AMFI code, NSE symbol, BSE code, ticker |
| Family scope    | No                                            |
| PK              | `id`                                          |
| Source of truth | Yes                                           |
| Privacy         | Catalogue                                     |
| RLS             | Catalogue-read                                |
| Write           | Audited RPC                                   |
| History         | `valid_from` / `valid_to`; old rows kept      |
| Phase           | 6A                                            |

Constraints: unique `(scheme, value, valid_from)`. Do not identify a fund by name.

### `instrument_listings`

| Item            | Proposal                           |
| --------------- | ---------------------------------- |
| Purpose         | Exchange listing of one instrument |
| Family scope    | No                                 |
| PK              | `id`                               |
| Source of truth | Yes                                |
| Privacy         | Catalogue                          |
| RLS             | Catalogue-read                     |
| Write           | Audited RPC                        |
| History         | Listing and delisting dates kept   |
| Phase           | 6A, used by 6B                     |

### `investment_accounts`

| Item            | Proposal                                                                        |
| --------------- | ------------------------------------------------------------------------------- |
| Purpose         | Privacy, manager and custodial boundary                                         |
| Family scope    | Yes                                                                             |
| PK              | `id`                                                                            |
| FKs             | `family_id`; `(institution_id, family_id)`; `(managed_by_member_id, family_id)` |
| Source of truth | Yes, for access metadata. Not for balances                                      |
| Privacy         | Family-financial. Default `private`                                             |
| RLS             | Existing `can_view_record` / `can_edit_record` / `can_create_record`            |
| Write           | Audited RPCs for create, archive, privacy, manager                              |
| History         | Archive, never delete                                                           |
| Phase           | 6A                                                                              |

| Field                     | Type        | Notes                                                                        |
| ------------------------- | ----------- | ---------------------------------------------------------------------------- |
| `account_kind`            | text        | `demat`, `folio`, `ppf`, `nps`, `fd`, `bond`, `gold`, `cash_broker`, `other` |
| `name`                    | text        | User label                                                                   |
| `account_currency`        | char(3)     |                                                                              |
| `external_ref_hint`       | text        | Optional last 4 only in first release                                        |
| `privacy`                 | text        | Existing four levels                                                         |
| `managed_by_member_id`    | uuid        | Manager, not automatically owner                                             |
| `opened_on` / `closed_on` | date        | Nullable                                                                     |
| `archived_at`             | timestamptz |                                                                              |

Must register with `record_manager_id`, `record_owner_ids` and `record_access_state`.

### `investment_account_owners`

| Item            | Proposal                                                  |
| --------------- | --------------------------------------------------------- |
| Purpose         | Legal owners of the account, effective-dated              |
| Family scope    | Yes                                                       |
| PK              | `id`                                                      |
| FKs             | `(account_id, family_id)`, `(member_id, family_id)`       |
| Source of truth | Yes, for access ownership                                 |
| Privacy         | Visible with the account                                  |
| RLS             | Account-visible                                           |
| Write           | Steward RPC only                                          |
| History         | Close period with `effective_to`. Never rewrite or delete |
| Phase           | 6A                                                        |

| Field            | Type          | Notes                      |
| ---------------- | ------------- | -------------------------- |
| `member_id`      | uuid          | Login not required         |
| `share_percent`  | numeric(7, 4) | `> 0` and `<= 100`         |
| `effective_from` | date          | Inclusive                  |
| `effective_to`   | date          | Exclusive, null if current |

Constraints:

- no overlapping periods for the same account and member
- for every date, active shares total exactly 100
- a new set is inserted; old rows keep their shares

These owners feed `record_owner_ids` for access. They do not by themselves set holding beneficial ownership.

### `investment_account_holders`

| Item            | Proposal                            |
| --------------- | ----------------------------------- |
| Purpose         | Statement or custodial holder names |
| Family scope    | Yes                                 |
| PK              | `id`                                |
| Source of truth | Yes, for statement identity         |
| Privacy         | Account-visible                     |
| RLS             | Account-visible                     |
| Write           | Steward RPC                         |
| History         | Ended, not deleted                  |
| Phase           | 6A                                  |

A holder name grants no access. `member_id` may be null until mapped.

### `investment_holdings`

| Item            | Proposal                                                                      |
| --------------- | ----------------------------------------------------------------------------- |
| Purpose         | Stable identity of one instrument inside one account. Not a balance           |
| Family scope    | Yes                                                                           |
| PK              | `id`                                                                          |
| FKs             | `(account_id, family_id)`, `instrument_id`                                    |
| Source of truth | Identity only                                                                 |
| Privacy         | Account-visible                                                               |
| RLS             | Account-visible                                                               |
| Write           | Created by the posting RPC when the first event for that instrument is posted |
| History         | Closed when quantity is zero; row kept                                        |
| Phase           | 6A                                                                            |

Constraints: unique `(account_id, instrument_id)`. No quantity or value columns.

### `investment_holding_owners`

| Item            | Proposal                                                            |
| --------------- | ------------------------------------------------------------------- |
| Purpose         | Beneficial owners of one holding, effective-dated                   |
| Family scope    | Yes                                                                 |
| PK              | `id`                                                                |
| FKs             | `(holding_id, family_id)`, `(member_id, family_id)`                 |
| Source of truth | Yes, for economic ownership                                         |
| Privacy         | Account-visible                                                     |
| RLS             | Account-visible. Being a beneficial owner does **not** grant access |
| Write           | Steward RPC                                                         |
| History         | Close period; never rewrite                                         |
| Phase           | 6A                                                                  |

Same period and 100% rules as account owners.

On first holding creation, the posting RPC copies the account’s current legal owners into the first beneficial-owner set. Later account-owner changes do not rewrite holding owners.

### `investment_events`

| Item            | Proposal                                             |
| --------------- | ---------------------------------------------------- |
| Purpose         | Immutable posted header                              |
| Family scope    | Yes                                                  |
| PK              | `id`                                                 |
| FKs             | `(account_id, family_id)`                            |
| Source of truth | Yes                                                  |
| Privacy         | Account-visible                                      |
| RLS             | Account-visible                                      |
| Write           | Post, reverse and replace RPCs only                  |
| History         | Never updated except `reversed_by_event_id` set once |
| Phase           | 6A                                                   |

| Field                  | Type           | Notes                                                        |
| ---------------------- | -------------- | ------------------------------------------------------------ |
| `event_type`           | text           | See assessment                                               |
| `trade_date`           | date           |                                                              |
| `settlement_date`      | date           | Nullable                                                     |
| `currency`             | char(3)        | Transaction currency                                         |
| `fx_rate_used`         | numeric(24, 8) | Copied rate, nullable if same as reporting need              |
| `source`               | text           | `manual`, `import`, `corporate_action`, `system`             |
| `external_reference`   | text           | Nullable                                                     |
| `idempotency_key`      | text           |                                                              |
| `reverses_event_id`    | uuid           | Set on a reversal header                                     |
| `reversed_by_event_id` | uuid           | Set on the original                                          |
| `linked_event_id`      | uuid           | Optional cross-account transfer pair if two headers are used |
| `opening_on`           | date           | Pokkisham opening date                                       |
| `original_acquired_on` | date           | Nullable if unknown                                          |
| `cost_status`          | text           | `known`, `partial`, `unknown`, or null if not an opening     |
| `evidence_note`        | text           | Source of opening evidence                                   |
| `corporate_action_id`  | uuid           | Nullable, later catalogue                                    |
| `notes`                | text           |                                                              |

Constraints:

- unique `(account_id, idempotency_key)`
- a reversal points at exactly one original
- an original can be reversed once
- posted financial fields are immutable
- unknown opening cost stores null cost, never `0` as a substitute

Indexes: `(account_id, trade_date, id)`, [6A.9](phase-6a-9-ledger-integrity-remediation.md) reserves each supplied reference per account and source for one immutable correction chain.

### `private.investment_execution_claims` — 6A.9

The primary key is `(account_id, source, external_reference)`. A composite foreign key binds the root event, account and family. The trigger maintains claims in the same transaction as posting. No client grants. Claims remain after reversal. Historical event rows stay immutable.

### `investment_event_lines`

| Item            | Proposal                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| Purpose         | Quantity, cash, income, cost and transfer legs                                                               |
| Family scope    | Yes                                                                                                          |
| PK              | `id`                                                                                                         |
| FKs             | `(event_id, family_id)`, `(holding_id, family_id)` nullable, `(counterparty_account_id, family_id)` nullable |
| Source of truth | Yes                                                                                                          |
| Privacy         | Account-visible                                                                                              |
| RLS             | Account-visible                                                                                              |
| Write           | Same posting RPC as the header                                                                               |
| History         | Immutable                                                                                                    |
| Phase           | 6A                                                                                                           |

| Field                     | Type           | Notes                                                                                      |
| ------------------------- | -------------- | ------------------------------------------------------------------------------------------ |
| `line_no`                 | integer        |                                                                                            |
| `line_kind`               | text           | `security`, `cash`, `income`, `withholding`, `cost_adjust`, `transfer_lot`, `cash_in_lieu` |
| `holding_id`              | uuid           | Required for security and transfer-lot lines                                               |
| `quantity_delta`          | numeric(24, 8) | Signed                                                                                     |
| `amount`                  | numeric(20, 4) | Signed cash or income amount                                                               |
| `currency`                | char(3)        |                                                                                            |
| `gross_amount`            | numeric(20, 4) | For income lines                                                                           |
| `lot_id`                  | uuid           | Transfer or disposal lineage                                                               |
| `parent_lot_id`           | uuid           | Bonus or merger lineage                                                                    |
| `original_acquired_on`    | date           | Carried on transfer and opening lots                                                       |
| `counterparty_account_id` | uuid           | Other side of a same-family transfer                                                       |

Constraints: unique `(event_id, line_no)`. A transfer line cannot increase family quantity. Cash lines derive the cash ledger.

### `investment_event_charges`

| Item            | Proposal                                                                                |
| --------------- | --------------------------------------------------------------------------------------- |
| Purpose         | Brokerage, STT, GST, stamp, withholding already not stored as a line, exit load, FX fee |
| Family scope    | Yes                                                                                     |
| PK              | `id`                                                                                    |
| Source of truth | Yes                                                                                     |
| Privacy         | Account-visible                                                                         |
| RLS             | Account-visible                                                                         |
| Write           | Posting RPC                                                                             |
| History         | Immutable                                                                               |
| Phase           | 6A                                                                                      |

`included_in_performance_cost` is a boolean. Tax deductibility is a later tax-module rule.

### `account_valuations`

| Item            | Proposal                                                       |
| --------------- | -------------------------------------------------------------- |
| Purpose         | Private statement close or steward override                    |
| Family scope    | Yes                                                            |
| PK              | `id`                                                           |
| Source of truth | Yes, as a valuation event. Does not change quantity            |
| Privacy         | Account-visible                                                |
| RLS             | Account-visible                                                |
| Write           | Audited RPC                                                    |
| History         | New dated row; old rows kept. Corrections reverse or supersede |
| Phase           | 6A                                                             |

| Field         | Type           | Notes                                 |
| ------------- | -------------- | ------------------------------------- |
| `holding_id`  | uuid           | Nullable for account-level FD or gold |
| `valued_on`   | date           |                                       |
| `unit_price`  | numeric(24, 8) | Nullable                              |
| `total_value` | numeric(20, 4) |                                       |
| `currency`    | char(3)        |                                       |
| `source`      | text           | `statement`, `manual_override`        |
| `quality`     | text           | `statement`, `manual`, `estimated`    |

### `market_prices`

| Item            | Proposal                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| Purpose         | Dated price or NAV                                                                                       |
| Family scope    | Family-scoped in 6A–6C for manual prices. Public catalogue prices only after a licensed feed is approved |
| PK              | `id`                                                                                                     |
| Source of truth | Yes, for that source and date                                                                            |
| Privacy         | Family manual prices: family membership. Public prices: catalogue. Neither stores holdings               |
| RLS             | AAL2; family prices also require membership                                                              |
| Write           | Audited RPC                                                                                              |
| History         | New source/date rows; no silent overwrite                                                                |
| Phase           | 6A family manual; public later                                                                           |

Constraints: unique `(family_id, instrument_id, price_date, source)` for family prices.

### `fx_rates`

| Item            | Proposal                                                    |
| --------------- | ----------------------------------------------------------- |
| Purpose         | Dated conversion rates entered from a contract or statement |
| Family scope    | Yes, until a licensed source is approved                    |
| PK              | `id`                                                        |
| Source of truth | Yes                                                         |
| Privacy         | Family membership. No holdings                              |
| RLS             | AAL2 and membership                                         |
| Write           | Audited RPC                                                 |
| History         | Kept                                                        |
| Phase           | 6A store; 6E reporting                                      |

Rate convention must be documented on the row: quote units per one base unit.

---

## Later-phase tables

### `mutual_fund_schemes` — 6C

Catalogue extension of `instruments`. Unique AMFI code. Plan and option. Folio stays on the account.

### `corporate_actions` — 6B

Catalogue definition: type, dates, ratios, cash, target instrument, source. Application is an `investment_events` posting, idempotent per account, action and date.

### `portfolios` and `portfolio_accounts` — 6D

Optional grouping. Portfolio visibility never grants account access. A portfolio total includes only accounts the viewer can already see.

### `sip_plans` — 6C

Instruction only. Each instalment still posts an ordinary event.

### `import_batches`, `import_rows`, `reconciliation_items` — 6B-I, expanded in 6G

[Decision 21](phase-6b-i-zerodha-report-design.md) requires broker-neutral evidence with version, file digest, account, source reference, locator, classification, original charge scope and many-to-many event links. Separate source observations from confirmed events. These are conceptual fields pending verified parser contracts.

Family-financial. Staging only until confirmation. `raw_payload` is account-visible and never written to audit logs. Files stay in private Storage.

Import rows inherit the mapped account’s visibility. Unmapped rows are visible only to the uploading steward.

### `derived_holdings` and `derived_tax_lots` — optional cache from 6D

Derived only. Not client-writable. Invalidated by a source watermark of the latest event, ownership change, price or valuation for that account. If the watermark is stale, recompute. Never treat the cache as truth.

`derived_tax_lots` stores lot identity, original acquisition date, parent lot, remaining quantity and remaining FIFO cost.

---

## Ownership and family consistency

- Every family FK is composite.
- A transfer counterparty account must be in the same family.
- Cross-family transfers are unsupported.
- Holding owners, event lines and valuations cannot point at another family’s account.
- Catalogue instruments have no `family_id`. Family events reference them by id only.

## Privacy summary

| Class            | Tables                                                                                                                           | Who may read                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Catalogue        | instruments, identifiers, listings, later schemes, later public prices, later corporate-action definitions                       | AAL2 users. No family amounts                         |
| Family-financial | accounts, owners, holders, holdings, holding owners, events, lines, charges, valuations, family prices, family FX, later imports | Account privacy. Family Admin has no private override |
| Derived          | holdings cache, tax lots                                                                                                         | Same as the parent account                            |

Search for an instrument never returns another family’s accounts. A holding appears only through a visible account.

## Implemented Phase 6B additions

- `instruments.family_id` is null for the curated public catalogue. Family-created INR equity and ETF names require active membership and protected access. `indian_listings` stores the family, instrument, ISIN, NSE and BSE symbols and half-open validity dates. Both listings resolve to one holding. The manual namespace conservatively reserves historical identifiers.
- `investment_events.event_type` adds rights, split, bonus and dividend. Ratio numerators and denominators come from the immutable request. The authorized projection includes reference, source, ratio and settlement date. Account-local IDs remain the display keys.
- `investment_event_charges` separates brokerage, STT, GST, stamp, exchange, SEBI and other verified trade charges. The legacy aggregate fee input and the classified object are mutually exclusive.
- Dividend lines store gross income, withholding and other deductions (cost_adjust on this type). A receipt has a net cash line. A fully reinvested distribution has a security line instead. Split security lines contain the signed change. Bonus uses a security increase and linked lot fragments, which do not count twice.
