# Phase 6 investment architecture assessment

**Historical architecture assessment.** See the [6A report](phase-6a-implementation-report.md) for implementation progress.

Development only. Production was not contacted. No application code, migration, Edge Function, hosted setting, backup process, or business logic was changed. Synthetic data only. Investment functionality was not implemented.

## Revision history

| Date             | Change                                                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 22 December 2026 | Initial Phase 6 assessment                                                                                                                                                                                                                                                                  |
| 22 December 2026 | Final architecture revision. Separated account legal ownership from holding beneficial ownership. Replaced the single-row event model with headers and lines. Locked weighted-average performance cost, FIFO tax lots, cash-ledger rules, transfer lineage, and XIRR measurement boundaries |

## Verdict

**User approved decisions 1–20 and 6A on 22 December 2026. This assessment captures the pre-implementation baseline.**

Pokkisham already has family identity, privacy, MFA/AAL2, audited RPCs, decimal-safe money, document history and reminder dates. It does not yet have investment accounts, instruments, transactions, valuations, market prices or live investment totals. The overview still shows labelled sample financial figures.

The recommended design treats **financial events as the source of truth**. Holdings, remaining cost, performance, allocation and tax lots are derived. The investment account remains the default privacy boundary. Beneficial ownership of a holding does not grant access. Family Admin still has no automatic view of private investments. Performance uses weighted-average cost. Tax lots use FIFO. Market data stays optional and manual at first.

The backup and restore approval gate remains mandatory before real family data. Paid market-data licences also need separate approval.

---

## 1. Executive summary

Pokkisham should grow an investment module that can show Indian stocks, mutual funds, US securities, retirement products, deposits, bonds and gold without a later rewrite.

The existing dashboard types in `packages/shared-types/src/wealth.ts` and calculations in `packages/business-logic/src/portfolio.ts` already know asset classes, invested amount, current value and ownership shares. Those figures are currently supplied by fictional sample holdings. Phase 6 should replace that shortcut with derived positions.

The most important revised design choices are:

1. Posted events, with headers and lines, are the source of truth. Holdings are never typed in as current balances.
2. The **investment account** is the privacy and access record. A **holding** has its own beneficial owners, which may differ from the account’s legal owners.
3. Beneficial ownership affects member exposure and later tax reporting. It does not grant visibility.
4. Opening holdings are explicit opening-position events. Unknown cost stays unknown.
5. Family totals include only records the viewer can already see.
6. Performance P&L uses weighted-average cost. Tax lots use FIFO. The two methods stay independent.
7. Transfers preserve lot identity, original acquisition date and cost. A transfer inside the measured set is not a sale.
8. No NSE, BSE, AMFI, FBIL, US exchange or broker feed is assumed free or redistributable.
9. Phase 6A establishes accounting contracts and tests. The full XIRR product remains 6D.
10. Implementation should follow 6A through 6G after approval. This assessment does not start 6A.

---

## 2. Existing architecture assessment

### What already exists

| Area           | Current state                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------- |
| Apps           | Next.js web, Expo mobile, shared TypeScript packages                                           |
| Backend        | Supabase Auth, Postgres RLS, Edge Functions for documents only                                 |
| Identity       | Login, family person and membership are separate. Legal owners need no login                   |
| Privacy        | `private`, `shared`, `family`, `admin_only`. Family Admin has no private override              |
| MFA            | Protected family data requires verified TOTP and AAL2                                          |
| Writes         | Clients `SELECT` only. Mutations go through audited `security definer` RPCs                    |
| Money          | Decimal strings, `decimal.js` with 40 digits and HALF_UP. No implicit FX                       |
| Ownership      | Financial shares must total 100%. Member views apportion; family totals count each record once |
| Documents      | Private vault, immutable versions, steward sharing                                             |
| Reminders      | Live calendar, generic in-app notices, development `pg_cron`                                   |
| Investments UI | Navigation remains locked. Overview financial cards still use sample data                      |
| XIRR / lots    | Documented as later work. No implementation exists                                             |

Verified from repository inspection on 22 December 2026. Latest implementation commit at inspection: `83316b6` on `main`.

### Existing financial principles to keep

From [`docs/architecture/financial-data.md`](architecture/financial-data.md) and `packages/business-logic`:

- Net worth is assets minus liabilities. Insurance cover is never an asset.
- Investment value uses current holdings. Ordinary cash, property and “other” count in net worth, not in investment return.
- Family economic exposure counts each visible record once. Member exposure uses legal share.
- Mixing currencies throws. Conversion needs an explicit rate and as-of date.
- Transactions will become the source of truth. Valuations stay dated snapshots.
- XIRR belongs to performance. FIFO tax lots belong to a later tax module.

`summarizeInvestments()` currently computes absolute return as current value minus invested amount. That is a useful dashboard figure, but it is not XIRR.

The existing member-breakdown helper apportions a whole record by that record’s owners. Investment member exposure must instead use **holding beneficial ownership**, because one account may contain holdings that belong to different people.

### Existing authorization pattern to reuse

Documents and reminders are the reference records:

- `family_id`, `privacy`, `managed_by_member_id`
- legal owners in a child table
- `private.can_view_record` / `can_edit_record` / `can_create_record`
- steward-only grant, revoke, owner and manager changes
- newly linked logins get no owner access until the manager confirms
- catalogue tests fail if a record table is missing from `record_manager_id` or `record_owner_ids`
- aggregates must use `security_invoker` views or already-filtered snapshots

A reminder linked to a document follows the document’s current visibility. An investment maturity reminder must follow the account’s current visibility.

### What is not implemented

- No investment account, instrument, transaction, lot, price or FX tables
- No investment RLS, RPCs or UI
- No import batches
- No live net worth
- `ASSET_CLASSES` does not yet include Sovereign Gold Bonds as a distinct class
- Database conventions already anticipate `numeric(20, 4)` money and `numeric(24, 8)` quantities

---

## 3. Proposed investment architecture

```mermaid
flowchart TB
  subgraph FamilyRecords["Authorized family records"]
    Account["Investment account"]
    Holding["Holding identity"]
    Event["Posted event header and lines"]
    Val["Private valuations"]
  end
  subgraph Reference["Shared or family reference data"]
    Instrument["Instrument catalogue"]
    Price["Public or family prices"]
    Fx["FX rates"]
    CA["Corporate-action definitions"]
  end
  subgraph Derived["Derived, never edited as truth"]
    Qty["Quantity, cash and WAC cost"]
    Lots["FIFO tax lots"]
    Perf["Performance engine"]
  end
  Account --> Holding
  Account --> Event
  Event --> Qty
  Event --> Lots
  Val --> Perf
  Price --> Perf
  Instrument --> Event
  CA --> Lots
  Fx --> Perf
  Qty --> Perf
```

Layers:

1. **Reference catalogue.** Instruments, identifiers, listings, later fund schemes. Shared, with no family amounts.
2. **Family records.** Accounts, holders, legal owners, holding identities, beneficial owners, posted events, private valuations, later imports.
3. **Derived state.** Quantity, cash, weighted-average cost, FIFO lots, market value.
4. **Calculation engines.** Performance in shared business logic. Tax later, separately.
5. **Presentation.** Web and mobile read RLS-filtered rows, then call the shared engine.

No new backend framework. No paid service in the first implementation.

---

## 4. Entity relationship design

```mermaid
erDiagram
  families ||--o{ investment_accounts : contains
  family_members ||--o{ investment_account_owners : legal_share
  family_members ||--o{ investment_account_holders : statement_name
  investment_accounts ||--o{ investment_holdings : identifies
  investment_holdings ||--o{ investment_holding_owners : beneficial_share
  investment_accounts ||--o{ investment_events : posts
  investment_events ||--o{ investment_event_lines : lines
  investment_events ||--o{ investment_event_charges : charges
  instruments ||--o{ investment_holdings : names
  instruments ||--o{ instrument_identifiers : identified_by
  investment_accounts ||--o{ account_valuations : values
  instruments ||--o{ market_prices : priced
  families ||--o{ fx_rates : optional_family_rates
```

### Eight concepts that must stay distinct

| Concept                       | Meaning                                                       | Grants access?                                              |
| ----------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------- |
| Investment account            | Custodial container: demat, folio, PPF, FD, gold location     | Yes. This is the privacy record                             |
| Custodial or statement holder | Name printed by the broker, AMC or bank                       | No                                                          |
| Legal account owner           | Person who legally owns the account, with a share             | Yes, through existing owner rules, after login confirmation |
| Beneficial owner of a holding | Person who economically owns that security inside the account | No                                                          |
| Record manager                | Person who maintains the account record                       | Yes, as manager                                             |
| Login identity                | `auth.users`                                                  | Only through an active membership                           |
| Family membership             | Access period in one family                                   | Required for every check                                    |
| Investment portfolio          | Optional named group of accounts                              | No. Grouping never reveals a hidden account                 |

An account’s legal ownership percentages must not automatically determine beneficial ownership of every security inside it.

---

## 5. Database schema proposal

This is a proposal, not a migration. Full field lists are in [`docs/phase-6-investment-data-dictionary.md`](phase-6-investment-data-dictionary.md).

Conventions to keep:

- `uuid` keys, `family_id` on every family table, composite same-family FKs
- money as `numeric(20, 4)` plus currency
- quantities and unit prices as `numeric(24, 8)`
- calendar facts as `date`, never timezone-converted
- clients `SELECT` only
- writes through audited RPCs with `search_path = ''`
- history ended or reversed, never silently deleted

### Why headers and lines

A single transaction row is not enough. IDCW reinvestment, a switch, a transfer with several lots, a dividend with withholding, and a merger with cash-in-lieu are one economic event with several effects. Inventing a fake buy or sale would corrupt both performance and tax lots.

Recommended model:

- `investment_events`: immutable header
- `investment_event_lines`: quantity, cash, income, cost and transfer legs
- `investment_event_charges`: brokerage, STT, GST, withholding, exit load

A simple buy is still one header and a small set of lines. Complex events stay one posted event.

### Opening-position metadata

An opening-position event stores:

- Pokkisham opening date
- original acquisition date, if known
- historical quantity
- known original cost, or `cost_unknown` / `cost_partial`
- source and evidence note
- currency

Unknown cost never becomes zero.

### Tables needed in 6A

- family-scoped `institutions`
- `instruments`, `instrument_identifiers`, `instrument_listings`
- `investment_accounts`, `investment_account_owners`, `investment_account_holders`
- `investment_holdings`, `investment_holding_owners`
- `investment_events`, `investment_event_lines`, `investment_event_charges`
- `account_valuations`
- family-scoped manual `market_prices` and `fx_rates`
- transfer and lot-lineage fields on event lines

Later phases add fund schemes, public prices, corporate-action catalogues, portfolios, SIP plans, imports and optional derived caches.

Do not store current quantity or current value as authoritative columns.

---

## 6. Transaction model

### Event header types

| Type                                         | Purpose                                              |
| -------------------------------------------- | ---------------------------------------------------- |
| `buy` / `sip` / `contribution`               | Acquire units or add retirement capital              |
| `sell` / `redemption` / `partial_redemption` | Dispose of units                                     |
| `deposit` / `withdrawal`                     | Move account cash across the account boundary        |
| `dividend` / `interest` / `idcw_payout`      | Income, possibly with withholding                    |
| `idcw_reinvestment`                          | Income plus linked unit purchase, one header         |
| `return_of_capital`                          | Cash that reduces cost, not ordinary income          |
| `switch`                                     | Switch-out and switch-in lines on one header         |
| `transfer`                                   | Transfer-out and transfer-in lines, with lot lineage |
| `opening_position`                           | Starting quantity and cost status                    |
| `corporate_action`                           | Split, bonus, merger, demerger, cash-in-lieu         |
| `maturity`                                   | Close a deposit or bond and recognise proceeds       |
| `fee`                                        | Standalone fee paid from account cash                |
| `reversal`                                   | Opposite posted event linked to the original         |

### Line kinds

`security`, `cash`, `income`, `withholding`, `cost_adjust`, `transfer_lot`, `cash_in_lieu`.

### Semantics by event

| Event                             | Quantity         | Cash                             | Cost                                                                          | Income                 | Performance                                                 | Tax lot                                                |
| --------------------------------- | ---------------- | -------------------------------- | ----------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------------------- | ------------------------------------------------------ |
| Buy / SIP / contribution          | Up               | Out, or funded from account cash | Up by cash paid including eligible charges                                    | None                   | Acquisition cash flow if cash crosses the measured boundary | New lot                                                |
| Sell / redemption                 | Down             | In                               | Down by weighted-average cost for performance                                 | None                   | Disposal cash flow if proceeds cross the boundary           | FIFO consume                                           |
| Deposit                           | None             | Account cash up                  | None                                                                          | None                   | Contribution, not profit                                    | None                                                   |
| Withdrawal                        | None             | Account cash down                | None                                                                          | None                   | Withdrawal                                                  | None                                                   |
| Dividend / interest / IDCW payout | None             | Net cash up if retained          | Unchanged unless return of capital                                            | Gross and net recorded | Income. XIRR counts it only if cash leaves the measured set | None                                                   |
| IDCW reinvestment                 | Up               | Net zero if retained             | Up by reinvested amount                                                       | Gross and net recorded | No external cash flow if both legs stay inside              | New lot                                                |
| Return of capital                 | None             | Cash up                          | Cost down                                                                     | Not ordinary income    | Cash flow if cash leaves                                    | Cost of open lots reduced                              |
| Switch                            | Out and in       | Usually internal                 | Cost moves to the new holding                                                 | None                   | No family cash flow                                         | Lots close and reopen with lineage rules defined in 6C |
| Transfer                          | Move             | None unless a fee is paid        | Lots and cost move                                                            | None                   | None inside the same measured set                           | Same lot identity and original date                    |
| Opening position                  | Set              | Optional opening cash line       | Known, partial or unknown                                                     | None                   | No historical XIRR flow unless supplied                     | Opening lots                                           |
| Split                             | Up by ratio      | None                             | Total cost unchanged                                                          | None                   | No cash flow                                                | Each open lot quantity changes; date kept              |
| Bonus                             | Child lots added | None                             | Parent cost unchanged; child cost zero unless a later tax rule says otherwise | None                   | No cash flow                                                | Child lots linked to parents; bonus date               |
| Merger / demerger                 | Convert          | Cash-in-lieu if paid             | Cost allocated by stored ratio                                                | None                   | Cash-in-lieu is a disposal-like cash flow                   | Lineage kept                                           |
| Maturity                          | To zero          | Proceeds in                      | Cost closed                                                                   | Interest separate      | Disposal-like cash flow                                     | Lots closed                                            |
| Fee                               | None             | Out                              | None unless the fee is an acquisition charge on a buy                         | None                   | Cash flow if paid from measured cash                        | None                                                   |
| Reversal                          | Opposite         | Opposite                         | Restores prior derived state                                                  | Opposite               | Opposite if the original counted                            | Restores lots                                          |

### Required header fields

- account, event type, trade date, optional settlement date
- source, external reference, account-scoped idempotency key
- reversal link
- notes
- created-by
- for openings: original acquisition date, cost status, evidence

### Corrections

Posted events are immutable.

1. Post a linked reversal.
2. Post a replacement event.
3. Keep original, reversal and replacement readable.
4. Rebuild derived quantity, cash, WAC cost and lots.

Notes may be corrected through an audited RPC. Quantity, price, amount, date, instrument and ownership changes require reversal and replacement.

### Idempotency

Each header stores `unique (account_id, idempotency_key)`.

Imports later also match source, external reference, date, instrument, quantity and amount. A second confirm of the same statement creates no new events.

### Reminders

Completing a PPF or FD maturity reminder must not mature the holding or change cash. The financial event remains a separate confirmation.

---

## 7. Financial calculation architecture

Calculations belong in `packages/business-logic`, using the existing isolated `decimal.js` constructor. Postgres stores events and constraints.

| Figure                     | Method                                                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quantity and cash          | Derived from posted lines                                                                                                                           |
| Performance remaining cost | Weighted-average cost                                                                                                                               |
| Tax remaining cost         | FIFO lots                                                                                                                                           |
| Current value              | Price or valuation precedence in the calculation specification                                                                                      |
| Absolute return            | Current securities value minus remaining WAC cost. Existing dashboard meaning                                                                       |
| Total investment return    | Ending terminal value + external proceeds and paid-out income − external contributions − starting terminal value. See the calculation specification |
| XIRR                       | Dated cash flows across one measurement boundary, in one reporting currency                                                                         |
| Family exposure            | 100% of each visible account and holding                                                                                                            |
| Member exposure            | Holding beneficial share, plus account-cash share                                                                                                   |

Phase 6A must implement and test the accounting contracts: quantity, openings, WAC, cash, transfers, reversals, corporate-action lineage and incomplete states. Full XIRR product work stays in 6D.

Do not put live totals in a `security definer` view.

---

## 8. XIRR design

XIRR is defined only after the measurement boundary is chosen.

| Boundary              | External cash flows                                                                                                           | Terminal value                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Individual investment | Buys, sells, rights, paid-out income that leaves that holding’s measurement                                                   | Holding market value            |
| Investment account    | Deposits, withdrawals, and any cash that leaves the account. Internal buys funded by account cash are not extra contributions | Securities value + account cash |
| Named portfolio       | Flows that cross the set of visible included accounts                                                                         | Sum of those accounts           |
| Family portfolio      | Flows that cross the viewer’s visible investment accounts                                                                     | Sum of visible accounts         |

Internal transfers between two accounts inside the same boundary are not XIRR cash flows.

Broker cash:

- A deposit is a contribution, not profit.
- Account XIRR includes ending cash.
- Investment XIRR does not treat leftover broker cash as part of that security.
- Cash, paid-out dividends and terminal value must not be counted twice.

Family XIRR uses one reporting currency. Each historical flow uses its own dated rate. Missing FX makes the reporting-currency XIRR incomplete.

Member XIRR uses beneficial-owner shares on each holding flow, and account-owner shares on account-cash flows.

If the result is unknown, the engine returns a status and reason. It never returns 0%.

Solver details are in [`docs/phase-6-financial-calculation-specification.md`](phase-6-financial-calculation-specification.md).

---

## 9. Tax-lot architecture

Tax remains a separate module. Phase 6 stores the facts tax will later need. It does not hardcode current tax rates.

Official Income Tax Department guidance currently says demat securities use FIFO, and bonus shares have their own holding-period start ([Sale of Shares](https://www.incometaxindia.gov.in/sale-of-shares)). Those rules must be re-verified at tax-implementation time.

Lot rules:

- FIFO disposal
- partial sale consumes oldest remaining parcels
- split changes lot quantity and keeps the original date
- bonus creates child lots linked to parent lots, with the allotment date
- transfer carries lot identity, original date, cost and instrument identity
- grandfathering values, if still required later, are dated tax attributes, not overwritten purchase prices

Performance WAC and tax FIFO cost can differ after a partial sale. Both may be shown. They must be labelled separately.

Beneficial ownership on the disposal date is the ownership used for later member tax views. Access still follows the account.

---

## 10. Multi-currency model

Supported first: INR and USD. Currency codes remain ISO 4217 so later currencies can be added.

| Concept              | Meaning                                                                 |
| -------------------- | ----------------------------------------------------------------------- |
| Trading currency     | Currency of the instrument price                                        |
| Account currency     | Currency of account cash                                                |
| Transaction currency | Currency of the posted event                                            |
| Reporting currency   | One currency chosen for the calculation, usually family `base_currency` |

Rules:

- store original amounts and the rate actually used
- never add two currencies without an explicit conversion
- never rewrite historical cost with today’s rate
- family reporting and family XIRR use one reporting currency
- missing historical FX makes the converted figure incomplete

Decomposition for a value change with no intervening cash flow:

```
local_component = (end_local − start_local) × start_fx
fx_component = start_local × (end_fx − start_fx)
cross_component = (end_local − start_local) × (end_fx − start_fx)
reporting_change = local_component + fx_component + cross_component
```

`fx_contribution = fx_component + cross_component`.

FBIL reference rates are licensed and must not be scraped ([FBIL FAQ](https://www.fbil.org.in/uploads/Data_Fee_Schedule_FAQ_repl_3576a15203.pdf)). First approach: the user enters the contract-note or statement rate.

---

## 11. Market data and valuations

Manual prices and explicit valuations are sufficient initially. No scraping. No paid provider.

| Kind                        | Scope                                       | Use                                                      |
| --------------------------- | ------------------------------------------- | -------------------------------------------------------- |
| Public or reference price   | Catalogue, later and only if licensed       | Default market price                                     |
| Family manual price         | Family                                      | User-entered close or NAV the family is allowed to store |
| Statement closing valuation | Private account                             | Broker or CAS closing value                              |
| Private account override    | Private account                             | Steward correction for that holding                      |
| Stale price                 | Any of the above, older than the as-of date | Shown with its date                                      |
| Estimated value             | Explicitly marked                           | Never treated as official                                |
| Missing                     | No usable row                               | Value incomplete                                         |

Precedence for one holding on an as-of date:

1. private account override for that date
2. statement closing valuation for that date
3. family manual price for that date
4. licensed public price for that date, if later approved
5. latest earlier usable price or valuation, marked stale
6. missing

A public catalogue price never reveals that a family holds the instrument.

Every price or valuation stores as-of date, currency, source and quality.

---

## 12. Mutual fund model

A mutual fund is an instrument with a linked scheme record, added in 6C.

Identify a scheme by AMFI code and ISIN, never by display name. Direct and regular, growth and IDCW, are different instruments. Folio belongs on the account.

IDCW payout and IDCW reinvestment are income events. Reinvestment is one header with income and purchase lines. Growth plans do not invent dividends.

---

## 13. Corporate action model

Corporate actions change quantity or identity. They are not new cash investments unless cash is paid or received.

| Action        | Modelling                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------- |
| Split         | Adjust each open lot’s quantity. Keep dates and total cost                                   |
| Bonus         | Create child lots linked to parent lots. Parent dates stay. Bonus date is the allotment date |
| Rights        | Entitlement is not a purchase. Subscription is a buy                                         |
| Buyback       | Accepted quantity is a disposal                                                              |
| Merger        | Convert lots to the successor instrument. Allocate cost by stored ratio                      |
| Demerger      | Allocate parent cost by stored ratio. Child lots keep lineage                                |
| Symbol change | New identifier row. Same instrument and lots                                                 |
| Delisting     | Holding remains until sold or manually valued                                                |
| Cash-in-lieu  | Cash line plus quantity reduction. Not a fake full sale of the remaining holding             |

Processing is idempotent per account, instrument, action and date, and reversible by reversing the posted event.

Performance accounting may keep total cost unchanged on a bonus. Tax accounting still needs child lots and bonus dates. Those two views stay labelled.

---

## 14. Ownership and privacy model

### Access

The account is the privacy boundary. Holdings, events, lines, charges, valuations, imports and derived caches inherit account visibility.

Account legal owners, the manager, sharing grants and privacy follow the existing record rules. A pending owner-login link grants no owner access until the manager confirms.

Beneficial owners do **not** gain access merely by being beneficial owners. If a beneficial owner should see the account, a steward shares the account or makes that person a legal account owner.

A portfolio lists accounts. Seeing the portfolio never reveals an account the viewer cannot already see.

Document permissions stay independent.

### Ownership periods

Legal account owners and holding beneficial owners are effective-dated.

- `effective_from` is inclusive
- `effective_to` is exclusive, or null if current
- periods for the same person and record must not overlap
- for every date, active shares must total exactly 100
- a change closes the previous set and inserts a new set
- historical rows are never rewritten

### Which ownership applies

| Question                      | Ownership used                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| Who can open the account?     | Account privacy, legal owners, manager, grants                                                |
| Family economic exposure      | 100% of each visible account and holding                                                      |
| Member exposure today         | Current beneficial share of each visible holding; current legal share of visible account cash |
| Historical member performance | Beneficial or account-cash share on each cash-flow date                                       |
| Future tax reporting          | Beneficial share on the disposal or income date                                               |

### Conceptual authorization cases

1. Family Admin cannot see another member’s private demat.
2. Family Admin cannot infer that private value from totals. Hidden accounts are omitted. Always label totals as scoped to visible accounts.
3. A member cannot see another member’s private transaction through a portfolio.
4. An account manager does not automatically become beneficial owner.
5. A legal owner without a login remains an owner row on `family_members`.
6. A pending owner-login link does not grant access.
7. Revoked membership cannot read historical private records.
8. Export, chart, search and aggregation use the same RLS-filtered rows.

---

## 15. Import and reconciliation architecture

[Decision 21](phase-6b-i-zerodha-report-design.md) requires Zerodha Console files in 6B-I before 6C. 6G expands coverage. 6A events still carry source and account-scoped idempotency.

Uploaded files stay private. Parsing writes staging rows only. Confirmation is atomic. Statements are evidence. The user confirms. Reconciliation reports differences. Nothing is overwritten silently.

Official statement paths include CAMS / KFintech / MF Central CAS ([AMFI CAS](https://www.amfiindia.com/online-center/download-cas)) and NSDL / CDSL CAS ([NSDL CAS](https://www.nsdlcas.nsdl.com/), [CDSL CAS FAQ](https://www.cdslindia.com/CAS/FAQ.html)). Pokkisham should accept a user-downloaded file. It should not log into those portals.

---

## 16. Dashboard architecture

The future dashboard shows visible derived holdings only: value, remaining WAC cost, realized and unrealized P&L, income, allocation, later XIRR, recent events and income.

Label all totals as scoped to visible accounts. Never signal the existence of a hidden account.

Overview cards keep using `buildFamilyOverview()` after the snapshot is assembled from authorized live investments. Until then, sample figures stay labelled.

[Phase 6B](phase-6b-implementation-report.md) unlocked the protected manual INR demat screens on web and Android. The dashboard retains sample values.

---

## 17. Performance considerations

- index events by `(account_id, trade_date, id)`
- unique `(account_id, idempotency_key)`
- rebuild derived state for one account after a write
- cache holdings only as a rebuildable snapshot with a source watermark
- invalidate the cache when an event, ownership period, price or valuation affecting that account changes
- serialize writes to one account during reversal or later import
- deferred constraint triggers for 100% ownership in each effective period

Materialized views are unnecessary for the first release.

---

## 18. Security assessment

| Risk                                      | Required control                                          |
| ----------------------------------------- | --------------------------------------------------------- |
| Private holding leaked by a family total  | Totals use only RLS-visible accounts                      |
| Family Admin sees a private demat         | No admin override                                         |
| Portfolio used as a back door             | Portfolio membership never grants account access          |
| Beneficial owner treated as a viewer      | Beneficial ownership is economic only                     |
| AAL1 session reads investments            | Restrictive AAL2 policy and `require_protected_session()` |
| Import file readable from Storage         | Private bucket and authorized short-lived access          |
| Audit log stores amounts or folio numbers | Ids and event types only                                  |
| Public price used to infer holdings       | Catalogue has no family quantities                        |
| Service role used by the apps             | Forbidden                                                 |

Investment tables must register with the catalogue checks before they can ship.

---

## 19. Risks and contradictions resolved in this revision

| Earlier proposal                                       | Problem                                                        | Revision                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------- | ---------------------------------------------------------- |
| Account owners determine every holding’s member share  | One account can hold securities of different beneficial owners | Holding beneficial owners are separate and effective-dated |
| Single transaction row                                 | Complex events would need fake buys or sales                   | Header plus lines and charges                              |
| Performance cost “may use average or FIFO”             | Ambiguous P&L                                                  | Weighted average for performance; FIFO for tax             |
| Total return added income without a cash-boundary rule | Reinvested or retained income could be double-counted          | Boundary-specific terminal value and income rules          |
| Family-scoped idempotency                              | Two accounts could collide or fail to isolate retries          | Account-scoped idempotency                                 |
| Manual prices in a global catalogue                    | Family-entered prices could leak or collide                    | Family-scoped manual prices; public prices later           |
| Bonus “doubles quantity or creates a child lot”        | Tax dates would be lost                                        | Child lots required                                        |
| Transfer UI later, lineage unspecified                 | 6A events could not carry lots                                 | Transfer lineage is a 6A contract                          |
| Price precedence preferred a licensed same-day price   | No licensed feed is approved                                   | Private override, statement, family manual, then stale     |

Other risks:

- Market-data licensing remains a paid dependency if automation is wanted later.
- Tax citations and rates will change.
- Sample overview figures could be mistaken for live wealth if labels are removed too early.
- iOS remains unverified from earlier phases.
- Real family data remains blocked by the backup gate.

---

## 20. Recommended implementation sequence

| Phase                | Why this order                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| 6A Foundation        | Accounts, holdings, events, lines, ownership periods, RLS, transfer lineage and accounting contracts |
| 6B Indian equities   | First listed-market use, including corporate actions and income                                      |
| 6B-I Zerodha         | File import and reconciliation after separate scope and parser approval                              |
| 6C Mutual funds      | Schemes, folios, SIP, switches, IDCW                                                                 |
| 6D Performance       | Full XIRR, exposure and dashboard integration                                                        |
| 6E International     | USD events and historical FX                                                                         |
| 6F Other investments | PPF, NPS, FD, bonds, gold, SGB                                                                       |
| 6G Import            | Additional broker adapters and broader investment imports                                            |

No phase should begin until this revised assessment is approved.

---

## 21. Architecture decision register

Approval covers the revised register and 6A. Existing operational gates remain.

### Existing user-approved constraints

These are already in force and are not reopened here:

- Family Admin has no automatic private-record access
- Protected data requires TOTP and AAL2
- Clients are SELECT-only; writes use audited RPCs
- Production is off-limits
- Real family data is blocked by the backup gate
- No paid service without approval
- Transactions are the intended source of truth
- Tax and performance stay separate

### Original 14 decisions

| #   | Decision                                   | Recommended option                                                                                            | Reason                                                                | Consequences                                    | Unresolved risks                                                            | User approval |
| --- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------- | ------------- |
| 1   | Organise by owner, account, or both?       | Account for custody and privacy; holding beneficial owners for economics; optional portfolio for grouping     | One demat can hold assets of different people                         | More ownership tables                           | Users may confuse holder, owner and beneficial owner                        | Approved      |
| 2   | Derived holdings or editable balances?     | Derived only, including opening events                                                                        | Balances drift from history                                           | Opening UI must exist                           | Users may want a typed current value                                        | Approved      |
| 3   | Opening holdings without full history      | Opening event with date, quantity, cost status and evidence                                                   | Unknown must not become zero                                          | P&L incomplete until cost is known              | Incomplete tax lots                                                         | Approved      |
| 4   | Joint ownership over time                  | Effective-dated, non-overlapping periods totalling 100%                                                       | History must survive                                                  | Deferred period checks                          | Back-dated corrections need reversal of the ownership set, not silent edits | Approved      |
| 5   | Dividends and interest                     | Gross, withholding, net; reinvestment is linked lines; return of capital is separate                          | Prevent double counting                                               | More line kinds                                 | Statement formats differ                                                    | Approved      |
| 6   | Corporate actions and cost                 | Splits and bonuses are not buys; bonus child lots; mergers allocate stored cost                               | Quantity and tax dates stay honest                                    | Corporate-action engine in 6B                   | Tax treatment of some mergers needs later verification                      | Approved      |
| 7   | Missing historical prices                  | Incomplete value; stale dated price allowed; no today’s-price fill                                            | Invented values mislead                                               | Dashboards show gaps                            | Users may dislike blanks                                                    | Approved      |
| 8   | Transferred securities                     | Linked transfer lines; lots, dates and cost move; no sale inside the measured set                             | Prevents duplicate holdings and fake gains                            | 6A must store lineage                           | Cross-family transfers stay unsupported                                     | Approved      |
| 9   | Holdings bought before Pokkisham           | Same as opening positions                                                                                     | Avoid invented history                                                | Later import can replace an opening by reversal | Long histories may stay opening-based                                       | Approved      |
| 10  | Family performance ownership-weighted?     | Family view unweighted; member view uses beneficial shares                                                    | Matches existing family vs member distinction, corrected for holdings | Member totals use holding owners                | Cash ownership may differ from holding ownership                            | Approved      |
| 11  | FX versus local return                     | Store original amounts; convert each flow at its dated rate; show local, FX contribution and reporting return | Today’s rate must not rewrite cost                                    | Family XIRR needs one reporting currency        | Manual FX entry burden                                                      | Approved      |
| 12  | Tax lots, partial sales, corporate actions | FIFO tax lots; WAC performance; bonus child lots; transfers carry lots                                        | Matches demat FIFO guidance and keeps P&L stable                      | Two cost figures                                | Official tax rules must be re-verified later                                | Approved      |
| 13  | Broker account versus portfolio            | Keep separate                                                                                                 | Statements reconcile to accounts                                      | Portfolio is optional                           | Naming confusion                                                            | Approved      |
| 14  | Imported statements authoritative?         | No. Evidence plus confirmation                                                                                | Silent overwrite would destroy history                                | Zerodha in 6B-I                                 | Parser drift                                                                | Approved      |

### New decisions introduced by this revision

| #   | Decision                           | Recommended option                                | Reason                                    | Consequences                                  | Unresolved risks                               | User approval |
| --- | ---------------------------------- | ------------------------------------------------- | ----------------------------------------- | --------------------------------------------- | ---------------------------------------------- | ------------- |
| 15  | Event shape                        | Header, lines and charges                         | Complex events stay one posting           | Slightly more schema                          | Over-modelling simple buys                     | Approved      |
| 16  | Access versus beneficial ownership | Beneficial ownership never grants access          | Prevents a privacy back door              | A beneficial owner may need an explicit share | Some families may expect automatic access      | Approved      |
| 17  | Cash in account XIRR               | Include ending cash; deposit is contribution      | Account value is securities plus cash     | Investment XIRR stays security-only           | Users may compare the two XIRRs without labels | Approved      |
| 18  | Performance cost method            | Weighted average                                  | Stable remaining cost after partial sales | Differs from FIFO tax cost                    | Must be labelled                               | Approved      |
| 19  | Manual price scope                 | Family-scoped until a licensed public feed exists | Avoids leaking or colliding family prices | No shared NAV catalogue in 6A–6C              | Repeated manual entry                          | Approved      |
| 20  | Unknown numeric results            | Status plus reason, never 0% or zero cost         | Zero is a real financial value            | UI must show incomplete                       | More result states to display                  | Approved      |

---

### Decision 21 — Mandatory file-based investment ingestion

Approved by the product owner on 22 December 2026. Zerodha Console first, independent of broker credentials and Kite. The [adapter design and acceptance matrix](phase-6b-i-zerodha-report-design.md) governs evidence, versioning, security, preview, atomic confirmation, reconciliation and corrections. 6B must be compatible. 6B-I implementation approval is pending. It precedes 6C. 6G extends coverage.

### Decision 22 — External execution identity across corrections

Phase 6A.9 remediation approved 22 December 2026. The [implementation report](phase-6a-9-ledger-integrity-remediation.md) defines the database contract. Event UUIDs identify immutable postings. An account-scoped request key identifies a retry. Each non-null external identity belongs to one correction root for the life of the ledger, including after reversal. Correcting an identifier reserves both names for that chain.

Scope is the account UUID, the trusted source namespace and its exact execution key. Manual entries use `manual`. For future imports the account represents a specific broker account. Derive the broker and execution namespace on the server from an approved mapping. Use verified disambiguators where required, such as segment, exchange or trading date. Keep the same execution namespace across report categories. Never treat order IDs, filenames or report periods as unique execution IDs. Decision 21 and the 6B-I parser approval gate remain in force.

### Decision 23 — Permission lifecycle

[Phase 6A.10](phase-6a-10-authorization-concurrency-remediation.md) serializes sharing through parent and membership row locks. Recheck current authority after waiting. Explicit sharing ends on privacy transitions, archive, cancellation and recipient membership removal. Fresh grants require current authorization. Historical owners and posted events remain intact.

### Phase 6B implementation boundary

Family additions use one stable instrument with successive Indian listing periods. The curated catalogue remains operator-managed. Account facts never promote into family references. [Shared application commands](../packages/api-client/src/equity.ts) serve the Next server and Expo client using their authenticated sessions. All transactions, including fully reinvested distributions, use existing ledger RPCs and claim enforcement. Family reference creation is explicit. No broker integration or market feed is enabled.

### Decision 24 — Import readiness review

The product owner accepted the broker-independent architecture in principle through 6B-I.2. Zerodha is the first adapter. Require explicit confirmation of a reviewed preview and one atomic ledger confirmation. Execution identities remain permanently reserved. Restoration must be explicitly authorized and audited. External AI and OCR remain disabled.

File limits and staged retention are provisional. Original report retention and any aggregate charge allocation require separate owner approval. The earlier deletion proposal is not an approved policy. Structured contract note XML is a research option only. See the [format register](phase-6b-i-report-format-register.md) and [remediation report](phase-6b-i-readiness-remediation.md). No parser implementation or Phase 6C approval.

## Sources cited

- Income Tax Department, [Sale of Shares](https://www.incometaxindia.gov.in/sale-of-shares)
- AMFI, [Terms of Use](https://www.amfiindia.com/terms-of-use) and [Download CAS](https://www.amfiindia.com/online-center/download-cas)
- NSE, [Data Usage and Data Sharing Policy](https://avantiscdnprodstorage.blob.core.windows.net/legalupdatedocs/35757/NSE_issued_the_Data_Usage_and_Data_Sharing_Policy_OCT032024.pdf)
- BSE, [Information Products Tariff, February 2025](https://www.bseindia.com/downloads1/Information_Products_Pricing_Sheet.pdf)
- RBI, [FBIL takeover of reference rates](https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=44393)
- FBIL, [Data Fee Schedule FAQ](https://www.fbil.org.in/uploads/Data_Fee_Schedule_FAQ_repl_3576a15203.pdf)
- NSDL, [CAS](https://www.nsdlcas.nsdl.com/); CDSL, [CAS FAQ](https://www.cdslindia.com/CAS/FAQ.html)
- Zerodha, [Kite Connect data reuse](https://support.zerodha.com/category/trading-and-markets/general-kite/kite-api/articles/can-i-use-historical-and-live-data-taken-from-kite-connect-api-on-other-platforms)
- NYSE, [Market Data Policy Package](https://www.nyse.com/publicdocs/nyse/data/NYSE_Market_Data_Complete_Policy_Package.pdf)

These sources were read for architecture constraints. No account was created and no data was downloaded into Pokkisham.
