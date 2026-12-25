# 6B-I.1 • Zerodha report format register

Research snapshot 23 December 2026. Public Zerodha documentation only. No account, broker API or customer file was accessed. A download option verifies availability. A help illustration or glossary can establish meaning without establishing a machine-readable export layout.

**Only [P1 structural parsing](phase-6b-i-p1-structural-parser-report.md) is approved. All financial imports remain blocked.** For every entry below, unless explicitly identified, exact headers and order, mandatory versus optional source fields, account token and location, instrument and transaction identifiers, timezone, date masks, decimal scale, sign conventions, grouping, currency encoding and layout versions remain unverified. INR is the current application scope only. No XLS variant was established. No inference from Excel to a specific container. “Need” describes minimum evidence for that use. “Extra” is enrichment if supported. Missing documentation is not evidence of a missing field.

## 1. Equity tradebook • CSV partially verified

24 December 2026. [EQ-CSV-01](phase-6b-i-report-specification-verification.md) documents one independently sanitized CSV, all 13 observed headers, field representations and remaining gaps. [Fictional cases](../fixtures/zerodha/equity-tradebook-csv/README.md) cover that shape only. XLSX remains independently blocked.

[Console tradebook](https://support.zerodha.com/category/console/reports/other-queries/articles/where-can-i-see-all-the-trades-i-ve-taken-for-a-particular-period) offers CSV and XLSX by segment and period. External equity activity can include corporate actions, IPOs and OFS. Keep external and regular trades distinct. No authoritative version coverage, fill uniqueness guarantee, account binding, complete cost or delivery flag. Need verified account, segment, exchange, date, fill identity, security, direction, units, execution price, currency and explicit product evidence for posting. Extra order link, precise execution time and settlement references if available. Missing execution order that affects basis blocks posting.

## 2. Dividend statement • purpose verified

[Dividend tracking](https://support.zerodha.com/category/console/corporate-actions/dividends/articles/where-can-i-track-dividends-of-my-stock-holdings) describes an FY download and a reporting delay after record date. Cash goes to the bank. Container, payout key, gross versus actual cash, deduction coverage and payment dates remain open. Need beneficiary/account, instrument, distinct distribution and entitlement date for comparison. Extra rate and units. Require actual receipt, gross, withholding, other deductions and destination before income posting. A dated entitlement cannot prove receipt.

## 3. Contract notes • partial structure verified

[Download options](https://support.zerodha.com/category/console/reports/contract-note/articles/where-can-i-get-the-contract-notes-for-the-trades-i-ve-taken) include password-protected notes and PDF/XML choices. XML is outside proposed scope. Encrypted PDFs are blocked. Do not request PAN or passwords. Separate [legacy](https://support.zerodha.com/category/console/reports/contract-note/articles/contract-note-old-format) from [current layout](https://support.zerodha.com/category/console/reports/contract-note/articles/how-to-interpret-the-contract-note) effective 1 August 2024. Date alone cannot identify a layout.

Client and settlement details, ISIN-level aggregation across exchanges and trade detail in Annexure A serve different purposes. Documented labels include **Order No**, **Order time**, **Trade No**, **Trade time**, **Security/Contract description**, **Buy(B)/Sell(S)**, **Exchange**, **Quantity** and **Gross Rate per unit (Rs)**. Times have HH:mm:ss examples. Parenthesized payable totals are context-specific. Exchange settlements can use placeholder identifiers and times. DP and call-and-trade costs are excluded. No verified PDF coordinates, mandatory cell matrix or unique trade namespace. Need account, date, exchange, genuine trade number, instrument mapping and matching terms to corroborate a fill. Need settlement scope and classified totals for fee reconciliation. Extra remarks. Never expand average prices into individual executions.

## 4. Holdings • availability verified

[Dated portfolio report](https://support.zerodha.com/category/console/portfolio/console-holdings/articles/holding-report) confirms XLSX and historical selection from April 2017. User conversion to PDF creates a different artifact. Need account, cutoff, security and quantity. Extra value, price, cost and balance buckets if defined. Settlement basis, encumbrance treatment and historical instrument changes need evidence. No execution lineage established. Compare positions only.

## 5. Funds and ledger • availability and some narration verified

[Funds download](https://support.zerodha.com/category/console/ledger/articles/where-can-i-see-a-statement-of-all-my-transactions-with-zerodha) confirms CSV and XLSX. [Entry explanations](https://support.zerodha.com/category/console/ledger/articles/what-do-these-ledger-entries-mean) distinguish equity settlement numbers, bank references and other debits. These are narration semantics, not headers. Need account, posting date, direction, currency, amount, reason and scoped movement ID. Extra balance and settlement links, validating all supplied balances. Check segment and period scope. A settlement can cover many trades. No proven fill mapping or proof that each credit is new funding.

## 6. Demat • movement meanings verified

[Transaction statement](https://support.zerodha.com/category/console/portfolio/statement/articles/statement-of-transaction-sot-and-details-in-sot) explains Dr/Cr movements, off-market entries and bonus credits. [Combined history](https://support.zerodha.com/category/your-zerodha-account/transfer-of-shares-and-conversion-of-shares/cdsl-easi-easiest/articles/will-zerodha-send-me-holding-statements-for-my-investments) describes a CDSL route. Keep issuer, combined history and standalone statement versions separate. No verified Console container or position of DP/client identifiers. Need mapped demat account, security, date, direction, quantity and movement reference. Extra settlement and counterparty linkage when authorized. Custody does not establish acquisition cost, payment or beneficial transfer.

## 7. P&L • spreadsheet download verified

[Profit and loss](https://support.zerodha.com/category/console/reports/profit-and-loss-report/articles/where-can-i-get-my-profit-and-loss-reports-from) describes selection by segment and date and a spreadsheet download. Need account, report scope, instrument, period, gain category, amount and calculation basis for like-for-like comparisons. Extra trade links and charge breakdown. Verify summary versus detailed grain, treatment of open positions and adjusted costs. No authoritative execution or cash identity established.

## 8. Tax P&L • workbook concepts verified

[Capital gains download](https://support.zerodha.com/category/console/reports/taxation/articles/i-need-a-profit-and-loss-report-for-a-tax-audit-where-can-i-get-this-from) distinguishes FY and advance-tax ranges and explains differences between segment and trade charges for open trades. [Zerodha tax reports](https://zerodha.com/z-connect/taxation-for-traders/zerodha-tax-reports) describes Excel reporting and separate additional debits and credits. Need account, period, segment, instrument or aggregate scope, tax category and amount. Extra trade links, dividends and supporting costs. No verified sheet names, cell types, unique lot keys or guarantee of complete transfer history. Keep tax comparisons separate.

## Related corporate action evidence

External trades and demat credits above support investigation. Standalone corporate action export, ratio representation, identifier and dates remain unverified. Need issuer, dated security, action ID, type, ratio and entitlement/allotment evidence. Extra cash terms become mandatory where applicable. Block independent parsing.

## Evidence required to unblock each variant

Obtain a legitimate blank template or broker-published fictional example and specification under the existing privacy gate. Record source, retrieval date, artifact digest, version markers, sheet/page structure, exact labels, types, required/optional sections, units, identifiers and their uniqueness scope, totals and absent data. Verify independent exports including boundary cases. Review any formula or encryption dependency. Only then reproduce the verified structure synthetically and pair it with expected normalized observations and negative variants. Only EQ-CSV-01 currently has synthetic layout fixtures. Worked examples use domain values only.

## 6B-I.R • Acquisition and XML decision

Start with the [owner's offline guide](zerodha-report-download-and-sanitization-guide.md). The first requests in order of priority are equity tradebook, dividend statement, contract note variants and dated holdings. No original files are needed in this workspace. Record each observed layout separately from the evidence required to approve its identifier semantics and financial interpretation.

[Zerodha lists XML as a contract note report option](https://support.zerodha.com/category/console/reports/contract-note/articles/where-can-i-get-the-contract-notes-for-the-trades-i-ve-taken). The public guidance reviewed does not establish an XML namespace, schema, version, signature policy, element names, execution ID scope or field equivalence to PDF. Availability may vary. No XML schema or parser is approved.

If available, a structured document could avoid PDF coordinate extraction. Before considering it, obtain an official blank specification or a reviewed, independently reconstructed synthetic hierarchy. Establish encoding, root and namespace versions, cardinality, attribute versus element values, empty fields, precision, date/time conventions, account binding, settlement grouping, per-fill versus aggregated charges, control totals and correction identifiers. Compare against independently established note semantics. A sanitized example cannot validate a signature. Never treat an unsigned reconstruction as broker-authenticated.

Require a separately approved bounded streaming reader. Prohibit DTDs, entities, external resources, XInclude, transformations, remote schema retrieval and network access. Cap bytes, depth, nodes, attributes and text. Reject duplicate singleton elements, ambiguous namespaces, unexpected versions, embedded payloads and incomplete totals. Signed or encrypted variants need separate handling and review. Keep XML outside the upload allowlist.
