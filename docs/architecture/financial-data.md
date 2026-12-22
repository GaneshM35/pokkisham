# Financial data principles

Implemented in `packages/business-logic`. Accuracy beats presentation.

## Money

- Amounts are **decimal strings** (`"1250000.50"`) paired with an explicit ISO currency.
  JavaScript `number` is never used for authoritative money.
- Arithmetic uses an isolated `decimal.js` constructor (40 significant digits, HALF_UP).
- Rounding happens **only at display time** (`formatMoney`). Stored and computed values keep
  full precision.
- Mixing currencies throws `CurrencyMismatchError`. Conversion requires an explicit
  `FxRateTable` with an `asOf` date — there are no implicit or hard-coded rates.
- INR uses lakh/crore grouping (`₹12,34,567.00`, compact `₹12.35 L`, `₹1.25 Cr`). USD uses
  western grouping (`$1.25M`).

## Definitions used on the dashboard

| Figure           | Definition                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| Net worth        | Total assets (current value) − total liabilities (outstanding). **Insurance sum assured is never included.** |
| Investment value | Current value of assets whose class is an investment (stocks, funds, PPF, NPS, gold, FDs, bonds).            |
| Invested amount  | Net cost of the current holdings of those investments.                                                       |
| Overall returns  | Investment value − invested amount, and that as a % of invested amount. Absolute, **not annualised**.        |
| Allocation       | Share of total asset value per asset class.                                                                  |
| Member breakdown | Each record apportioned by legal ownership share; member totals reconcile exactly to the family total.       |

Real estate, cash and "other" count towards net worth but not towards investment value or
returns.

## Ownership and exposure

- A record's legal owners are family **members** (who may not have a login), each with a
  share; shares must total exactly 100%.
- The member who enters or manages a record is stored separately (`managedByMemberId`).
- **Family economic exposure** counts each record once, in full. **Member views** use the
  member's legal share. These are different questions and both are supported.

## Investment ledger

The [6A engine](../phase-6a-implementation-report.md) replays posted events for WAC performance, cash and FIFO lineage. Legal ownership governs account access. Holding beneficial shares govern future member exposure. The existing demonstration breakdown still uses record-level ownership.

## Investment design

- Transactions are the source of truth for quantities and remaining cost.
- Valuations as dated snapshots, kept separate from cash flows.
- **XIRR** on dated cash flows for performance. Tax lots (FIFO) for capital gains are a
  separate calculation and are never mixed with performance metrics.
- Dividends and interest recorded as income cash flows, not as changes in holding cost.
