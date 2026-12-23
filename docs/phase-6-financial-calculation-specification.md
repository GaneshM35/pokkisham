# Phase 6 financial calculation specification

**Calculation design.** See the [6A implementation report](phase-6a-implementation-report.md) for implemented accounting contracts. Full XIRR remains Phase 6D.

This specification supports [`docs/phase-6-investment-architecture-assessment.md`](phase-6-investment-architecture-assessment.md). All arithmetic uses the existing isolated `decimal.js` constructor in `packages/business-logic`: 40 significant digits, HALF_UP. JavaScript `number` is not used for money, quantity, rates or XIRR.

## Revision history

| Date             | Change                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 22 December 2026 | Initial calculation proposal                                                                                                              |
| 22 December 2026 | Final revision. Locked WAC for performance, FIFO for tax, cash-boundary rules, XIRR statuses, FX decomposition and twelve worked examples |

Display rounding stays in `formatMoney()`. Stored and computed values keep full precision unless a rule below says otherwise.

Unknown is never replaced by zero.

---

## 1. Result statuses

Every derived figure returns a value **or** a status:

| Status               | Meaning                                                               |
| -------------------- | --------------------------------------------------------------------- |
| `ok`                 | Complete                                                              |
| `incomplete_price`   | Quantity known, value unknown                                         |
| `incomplete_cost`    | Cost unknown or partial                                               |
| `incomplete_fx`      | Reporting-currency conversion missing a dated rate                    |
| `incomplete_history` | Opening history insufficient for the requested figure                 |
| `invalid_cashflows`  | XIRR cannot be formed                                                 |
| `multiple_roots`     | More than one economically meaningful XIRR                            |
| `no_convergence`     | Solver failed                                                         |
| `not_applicable`     | Figure does not apply, for example average cost when quantity is zero |

A status other than `ok` has a null numeric result and a reason. The engine never returns `0` or `0%` to mean unknown.

---

## 2. Measurement boundaries

| Boundary              | Includes                                   | External cash flows                                                              | Terminal value                   |
| --------------------- | ------------------------------------------ | -------------------------------------------------------------------------------- | -------------------------------- |
| Individual investment | One holding                                | Buys, sells, rights, cash-in-lieu, income paid out of that holding’s measurement | Holding market value             |
| Investment account    | All holdings plus account cash             | Deposits, withdrawals, and cash that leaves the account                          | Securities value + account cash  |
| Named portfolio       | Visible accounts in the group              | Flows that cross that set                                                        | Sum of included visible accounts |
| Family portfolio      | All investment accounts the viewer can see | Flows that cross that visible set                                                | Sum of visible accounts          |

Internal transfers, switches and buys funded by cash already inside the boundary are not external XIRR flows.

Always scope aggregates to accounts visible to the viewer. A conditional label based on the presence of private accounts could reveal their existence. Coverage is separate from calculation status.

---

## 3. Definitions

| Term                       | Inputs                                                                        | Output                                   |
| -------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| Original invested capital  | Posted acquisition cash, including eligible charges, excluding later deposits | Money                                    |
| Remaining invested amount  | Weighted-average remaining cost of units still held                           | Money, or `incomplete_cost`              |
| Current securities value   | Quantity × usable unit price, or explicit valuation                           | Money, or `incomplete_price`             |
| Account cash               | Sum of posted cash lines                                                      | Money                                    |
| Realized P&L               | Net disposal proceeds minus WAC cost of units disposed                        | Money, or `incomplete_cost`              |
| Unrealized P&L             | Current securities value minus remaining WAC cost                             | Money, or incomplete                     |
| Gross income               | Gross dividend, IDCW or interest                                              | Money                                    |
| Net income                 | Gross minus withholding and other income deductions                           | Money                                    |
| Absolute return            | Current securities value minus remaining invested amount                      | Existing dashboard meaning               |
| Absolute return percentage | Absolute return / remaining invested amount × 100                             | Null if remaining amount is 0 or unknown |
| Total investment return    | See section 8                                                                 | Money, or incomplete                     |
| XIRR                       | Dated external cash flows plus terminal value                                 | Rate, or a non-ok status                 |

Insurance cover is never an investment value.

---

## 4. Quantity, cash and weighted-average cost

Quantity and cash are sums of posted line deltas after reversals.

Weighted-average performance cost:

```
after a buy:
  remaining_cost := remaining_cost + acquisition_cost
  quantity := quantity + bought_quantity
  average_cost := remaining_cost / quantity

after a sell of q units:
  cost_sold := average_cost × q
  remaining_cost := remaining_cost − cost_sold
  quantity := quantity − q
```

If any contributing lot or opening has unknown cost, remaining cost and P&L are `incomplete_cost`.

FIFO lots are maintained in parallel and are not used for performance P&L.

### Partial sale example inputs

See example 1.

---

## 5. Price and valuation precedence

For one holding on as-of date `D`:

1. private account override on `D`
2. statement valuation on `D`
3. family manual price on `D`
4. licensed public price on `D`, if later approved
5. latest earlier usable row, status still `ok` for value but quality `stale`
6. otherwise `incomplete_price`

A stale value must show its as-of date. Today’s price is never copied onto a missing historical date.

---

## 6. Income

Record gross, withholding, other deductions and net.

```
net_income = gross_income − withholding − other_income_deductions
```

Never add gross and net together.

Paid-out income that leaves the measured boundary is an external XIRR inflow and is **not** inside terminal value.

Income retained as account cash stays inside account terminal value and is **not** an extra XIRR inflow.

Reinvestment: income lines and purchase lines on one header. Net external cash flow is zero if both stay inside the boundary. Remaining cost increases by the reinvested amount.

Return of capital reduces remaining cost. It is not ordinary income.

---

## 7. Realized and unrealized P&L

Performance uses weighted-average cost.

```
realized_pnl = net_disposal_proceeds − wac_cost_sold
unrealized_pnl = current_securities_value − remaining_wac_cost
```

Tax later uses FIFO cost. The two realized figures may differ and must be labelled.

---

## 8. Returns

### Absolute return

```
absolute_return = current_securities_value − remaining_wac_cost
```

This matches the existing dashboard helper. It ignores realized gains and income.

### Total investment return

For a chosen boundary, from inception or from a documented start:

```
total_investment_return =
    ending_terminal_value
  + external_proceeds_and_paid_out_income
  − external_contributions
  − starting_terminal_value
```

`starting_terminal_value` is zero when measuring from inception with no opening market value, or the opening market value when measuring a later window.

This identity equals realized WAC P&L + change in unrealized P&L + net ordinary income, provided:

- terminal value follows the boundary rules in section 2
- retained income is either in terminal cash or counted as income, never both
- deposits are contributions, not return
- transfers inside the boundary contribute nothing

If opening cost or a required terminal value is missing, total return is incomplete.

---

## 9. XIRR

### Equation

Find `r` such that:

```
sum( cf_i / (1 + r) ^ (days_i / 365) ) = 0
```

`days_i` is the calendar-day count from the first cash-flow date. Actual/365. Same-day flows are allowed and keep a zero day count.

Signs: investor contribution negative; withdrawal, paid-out proceeds and terminal value positive.

### Solver

- arithmetic: existing `decimal.js` constructor
- primary method: Newton-Raphson, guess `0.1`, maximum 50 iterations
- success: absolute NPV `<= 1e-12` in the reporting currency units, or rate change `<= 1e-12`
- fallback: bracket `r` in `(-0.9999, 10]` by scanning steps of `0.01`, then bisection up to 80 iterations
- after a root is found, rescan the bracket for a second sign change of NPV; if found, status `multiple_roots`
- if no bracket exists: `invalid_cashflows` or `no_convergence`
- if fewer than one negative and one positive flow: `invalid_cashflows`
- missing terminal value: `incomplete_price`
- missing FX on any reporting-currency flow: `incomplete_fx`
- unknown opening cost does not by itself block XIRR if cash flows and terminal value are known; P&L may still be `incomplete_cost`

Never return `0` for a failed solve.

### Ownership of flows

- family XIRR uses 100% of visible accounts
- member XIRR multiplies holding flows by the beneficial share on that date, and cash-boundary flows by the account legal share on that date

---

## 10. Currency

Store original amounts. Convert only with an explicit dated rate.

```
reporting_amount = original_amount × dated_rate
```

Family XIRR uses one reporting currency.

Decomposition of a no-cash-flow value change is defined in the assessment:

```
local_component + fx_component + cross_component = reporting_change
fx_contribution = fx_component + cross_component
```

Missing rate: local figures may be `ok`; reporting figures are `incomplete_fx`.

---

## 11. Transfers

A transfer posts out and in lines, including one `transfer_lot` line per moved lot fragment.

Preserve lot identity or a child lot id, original acquisition date, remaining quantity, cost and instrument.

Inside the same measured boundary: no realized P&L, no XIRR flow, family quantity unchanged.

Across an account boundary: source quantity falls, destination quantity rises. Family quantity is unchanged. Account XIRR treats the transfer as a boundary flow only if the other account is outside the measured set; if fair value is unknown, that account XIRR is `incomplete_history`.

Partial transfers move a subset of lots, FIFO for tax lineage, and reduce WAC cost on the source by `average_cost × quantity_moved`.

---

## 12. Corporate actions

Split: each open FIFO lot quantity changes by the ratio; dates kept; total cost unchanged.

Bonus: child lots linked to parents; child cost zero for performance unless a later verified tax rule requires otherwise; bonus allotment date stored.

Performance WAC after bonus uses the new total quantity and unchanged total cost.

---

## 13. Rounding

| Stage               | Rule                                            |
| ------------------- | ----------------------------------------------- |
| Posted money        | `numeric(20, 4)`                                |
| Quantity, price, FX | `numeric(24, 8)`                                |
| Intermediate maths  | full `decimal.js` precision                     |
| Display             | `formatMoney()`                                 |
| Ownership shares    | `numeric(7, 4)`, each effective date totals 100 |

Prefer confirmed statement quantities over engine rounding of SIP units.

---

## 14. Worked examples

All amounts are exact decimals. Status is `ok` unless stated.

### Example 1 — Multiple buys and partial sales

Inputs:

- 2024-01-10 buy 10 at 100, brokerage 20
- 2024-06-01 buy 10 at 120, brokerage 20
- 2025-07-01 sell 12 at 150, charges 10
- as-of price 140

WAC outputs:

- first cost 1,020; second cost 1,220; total cost 2,240; quantity 20; average 112
- sell cost 12 × 112 = 1,344
- net proceeds 1,800 − 10 = 1,790
- realized P&L 446
- remaining quantity 8; remaining cost 896
- current value 1,120; unrealized P&L 224
- absolute return 224
- absolute return percentage 25%

FIFO tax outputs, labelled separately:

- lot A 10 cost 1,020; lot B 10 cost 1,220
- sell consumes A and 2 of B: tax cost 1,020 + 244 = 1,264
- remaining B: quantity 8, cost 976

### Example 2 — Broker cash deposit

Inputs:

- deposit 5,000
- buy using 1,020 of that cash
- remaining securities value 1,120

Outputs:

- account cash 3,980
- remaining invested amount 1,020
- account terminal value 5,100
- deposit is not profit
- investment absolute return 100
- account total return versus 5,000 contributed: 100, if no other flows

### Example 3 — Reinvested dividend

Inputs:

- holding value 1,200; remaining cost 1,000
- gross dividend 50; withholding 5; net 45 reinvested
- new units valued at 45; price of old units unchanged for this illustration

Outputs:

- gross income 50; net income 45
- remaining cost 1,045
- securities value 1,245
- unrealized P&L 200
- account terminal value 1,245 if no leftover cash
- total investment return 245
- account XIRR does not add an extra +45 inflow

### Example 4 — Paid-out dividend

Inputs:

- securities value 1,200; cost 1,000
- net dividend 45 paid to a bank outside the account

Outputs:

- account cash unchanged
- income 45
- terminal account value 1,200
- total investment return 245
- account XIRR includes +45 on the payment date and terminal 1,200, not 1,245

### Example 5 — Gross dividend and withholding

Inputs: gross 100; withholding 10; other deduction 2; net cash 88 retained.

Outputs:

- gross income 100
- net income 88
- account cash +88
- the engine must not report income of 188

### Example 6 — Split and bonus

Inputs:

- 10 shares, WAC cost 1,020, acquired 2023-01-10
- 1:2 split
- then 1:1 bonus on 2024-08-01

Outputs:

- after split: quantity 20, cost 1,020, lot date 2023-01-10
- after bonus: parent quantity 20, child quantity 20, child date 2024-08-01, child cost 0
- total quantity 40; total cost 1,020; WAC 25.5
- no XIRR cash flow

### Example 7 — Partial transfer between accounts

Inputs:

- account A: 20 shares, WAC cost 2,000, average 100
- FIFO lots: A1 10 acquired 2023-01-10; A2 10 acquired 2024-06-01
- transfer 6 shares to account B

Outputs:

- tax lineage moves 6 from A1, original date 2023-01-10
- A remains 14; WAC cost 1,400
- B receives quantity 6; cost 600
- family quantity remains 20; family cost remains 2,000
- family XIRR has no transfer cash flow
- no realized P&L

### Example 8 — Joint ownership change

Inputs:

- holding beneficial owners A 50 / B 50 from 2024-01-01 to 2025-07-01
- A 70 / B 30 from 2025-07-01
- holding value 1,000 on 2025-12-01
- both viewers can see the account

Outputs:

- family exposure 1,000
- current member exposure: A 700, B 300
- a 2025-01-01 cash flow still uses 50/50 for historical member performance
- overlapping periods are rejected
- B does not gain access merely by being a beneficial owner

### Example 9 — USD investment and INR reporting

Inputs:

- start value USD 1,000; start FX 80
- end value USD 1,200; end FX 85
- no intervening cash flow

Outputs:

- local change USD 200
- start INR 80,000; end INR 102,000; reporting change 22,000
- local component 16,000
- FX component 5,000
- cross component 1,000
- FX contribution 6,000

### Example 10 — Missing historical FX

Inputs: example 9, but end FX missing.

Outputs:

- USD figures `ok`
- INR value, INR return and INR XIRR `incomplete_fx`
- numeric INR result null, not 0

### Example 11 — Missing opening cost

Inputs: opening quantity 10 on 2026-04-01; original acquisition date unknown; cost status `unknown`; price 140.

Outputs:

- quantity 10
- current value 1,400
- remaining cost `incomplete_cost`
- realized and unrealized P&L `incomplete_cost`
- cost is not stored as 0

### Example 12 — Multiple XIRR roots

Inputs, same-year illustration of a sign-changing series:

- 2024-01-01: −100
- 2025-01-01: +230
- 2026-01-01: −132

Outputs:

- NPV can cross zero more than once
- status `multiple_roots`
- numeric XIRR null
- reason: more than one rate solves the cash-flow series

---

## 15. Double-counting checks

The engine must keep these separate:

- paid-out income versus terminal value
- retained cash versus a second income add-on
- deposits versus profit
- splits versus purchases
- transfer-out versus destination quantity in a family total
- USD value versus converted INR value
- insurance cover versus investment value
- hidden accounts versus viewer totals
- FIFO tax gain versus WAC performance or XIRR

Member beneficial-owner amounts for one visible holding must add back to that holding’s family amount.

## File reconciliation — permanent decision 21

Follow the [Zerodha-first adapter brief](phase-6b-i-zerodha-report-design.md). Count each confirmed execution, dividend and cash movement once across reports. Unknown costs remain unknown. Keep aggregate charges at original scope pending explicit allocation approval. Compare dated holdings and realized gains to broker statements without posting discrepancies or substituting broker tax P&L for WAC. Flag missing history, unclassified activity and unresolved differences before confirmation.

## 6A.9 corrections and replay

Every correction adds a reversal and replacement atomically. Exclude the reversal and its original from all economic calculations. Replay surviving records by trade date then sequence, including later disposals and fees, to rebuild cash, quantity, WAC, realized results and FIFO lots. Identity reservations are metadata and never enter balances. A failed correction must preserve every balance, lot, beneficial exposure, audit entry and prior claim. Use the ownership set applicable at the measurement date. A prior outbound transfer constrains replay until its dependent history is reversed.

The [6A.9 worked regression](phase-6a-9-ledger-integrity-remediation.md) covers a conflicting correction, successive valid corrections and a partial sale. Reference matching does not replace account-scoped retry protection or the future cross-report reconciliation in decision 21.

## 6B implementation notes

Only whole-unit results for each open lot are supported for ratios. A split uses new units per existing units, including consolidation. A bonus uses additional units per existing units. Both preserve remaining performance basis. Rights are paid acquisitions. Net dividends add to income and either cash or the basis of a same-holding reinvestment. Keep only one settlement effect. A separate discretionary purchase requires its own execution reference.

For the current INR view, ignore observations before the last active split or bonus. Prefer the latest date, then a private override, a statement and finally a family manual quote. Only explicit unit prices enter quantity times price. Historical totals are never added to that result. Mark earlier prices stale and show the source date. See the [financial verification](phase-6b-implementation-report.md).
