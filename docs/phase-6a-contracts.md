# Phase 6A implementation contracts

These implementation choices refine the approved [register](phase-6-investment-architecture-assessment.md). Use synthetic development data only.

## Visibility

- Active, verified AAL2 sessions see the full history of currently visible accounts. A former owner loses owner access immediately. Another valid access path remains independent. Pending confirmation is specific to the account and linked login and survives a later period for that login.
- Only legal account owners feed the access registry. Holding beneficial shares and statement names confer no access. Changes apply prospectively, end an earlier period and replace the entire share set. No overlapping sets or partial totals. A backdated opening uses the legal set effective on its date.
- An investment account is private by default. Stewards control its membership, privacy and archive. Archive preserves history. Both accounts must authorize a transfer and its reversal. Counterparty and pairing keys stay server-side. Account-local line ids prevent correlation through the other side's private ids.
- Restrict private investment audit entries to readers already entitled to the account. Never audit user text or amounts. Present “Accounts visible to you” consistently. No conditional indication of hidden records. Coverage and stale quality are separate from calculation status.
- Catalogue identities are public reference information only, curated by a trusted operator. Family reference data is intentionally shared with the family. Private statement entries stay account-scoped. No automatic promotion or external requests.

## Ledger

- Use decimal strings at the network boundary and reject excess fractional precision before storage. Money has four places, shares four, units and prices eight. Post explicit gross settlement amounts. Never reconstruct them from rounded quotes.
- First release uses one settlement currency per account. Deposits and withdrawals cross its boundary. Buys and sells use account cash. Fees on trades affect both settlement and performance cost or proceeds exactly once.
- Serialize writers on account rows in UUID order. Use trade date then stable posting sequence for replay. Reject negative cash and quantities at every prefix. Reverse with a linked header, omit both in replay, then rebuild from active events. Replacement is atomic. Notes stay immutable. Same key with different content fails.
- WAC and FIFO are independent. Preserve acquisition dates and FIFO fragments across transfers. Avoid recalculating private account basis using an unauthorized counterparty read. Reject corrections that invalidate already transferred provenance. Opening cost may be null. A flat position resets remaining cost.
- Full XIRR, corporate action processing and live dashboards remain later work. Before 6D verify same-date flows, close and tangent roots, search bounds, scale, fee reconciliation and non-convergence.
