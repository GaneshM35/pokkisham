# Synthetic review cases • EQ-CSV-01

Only the header and observed representations come from the sanitized template. All identifiers, dates, securities and economics here are invented. Treat instrument identifiers as lexical examples with no security-master or check-digit guarantee. Use a fictional as-of date after February 2031. These are static evidence cases, never approved posting inputs. See the [specification](../../../docs/phase-6b-i-report-specification-verification.md).

| File and fictional external context                         | Expected outcome                                                                                                                                                                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| first.csv under binding DEMO-A                              | Three observations. Preserve two distinct candidate fills on one order at the same second. Their calculated products are 200.50 and 301.50. The third product 150.000012 needs precision review. No net cost known.    |
| first.csv repeated for DEMO-A                               | Exact file retry. No duplicate financial event.                                                                                                                                                                        |
| overlap.csv after first.csv for DEMO-A                      | One matching observation and one additional observation. Four distinct complete row values across both files. No claim based on row equality alone.                                                                    |
| first.csv separately for DEMO-B in another fictional family | Independent identity scope. No disclosure or automatic cross-account link. Neither account can be identified from the bytes.                                                                                           |
| disputed.csv after first.csv for DEMO-A                     | First row has a changed price under the same candidate key. Flag a possible correction. Second row matches an assumed previously reversed root in this scenario. Keep it reversed. Never overwrite or restore.         |
| unresolved.csv                                              | First row lacks ISIN. Require resolution. The remaining rows deliberately reuse a trade ID across exchanges as a collision test. Preserve both and flag ambiguity. Different symbols for one ISIN need dated evidence. |

## Additional review scenarios outside the CSV

No sell spelling, derivatives code, intraday flag or optional-field rule was established. Do not invent a variant. Apply these synthetic domain cases separately after structural review.

- Assume separate verified delivery evidence later establishes a sale of two of five units at 120. Gross is 240. Without disposal fees, confirmed basis and verified execution identity, leave proceeds and gain unresolved. A sanitized sell example is still required for a CSV sale fixture.
- Assume independent evidence identifies the first order as intraday or a derivative. Stage the affected group as unsupported with zero delivery impact. If product evidence is absent, use unresolved classification.
- Keep a blank ISIN distinct from a missing header. A file without the isin column fails the shape contract. No field has verified broker optionality.

Every case expects **zero committed events, cash movements or new execution claims** at this stage. No account, correction, reversal or classification column was added.
