# Offline report template builder for Mac

This tool creates a small fictional example for structural review. It never uploads a file. **Automation cannot guarantee that a template is free of sensitive information.** Review the finished file yourself before deciding whether to share it.

## Before you start

1. Use a trusted Mac with Python 3.9 or newer already installed. The tool uses the standard library only. Disconnect Wi-Fi, Ethernet and other network connections. Disable cloud sync and clipboard sharing. Use local disk, away from iCloud Drive, shared folders, network volumes, Git, Pokkisham and Codex workspaces.
2. Keep original reports private. Never supply a login, password, PAN, signed document or original report to Codex. If an original is already under a project folder, arrange a private location yourself before proceeding. A Git ignore rule alone does not make a folder private.
3. Run this yourself in a separate Terminal session outside Codex. The following example creates a private working folder and copies only the tool and its fictional mapping example. Use a new folder name if this one exists.

```sh
python3 --version
umask 077
mkdir "$HOME/Pokkisham-Offline" && cd "$HOME/Pokkisham-Offline"
```

Stop if the directory command fails. From the new folder run the following, adjusting the project path if needed.

```sh
tool="$HOME/Projects/Personal/pokkisham/scripts/offline-report-sanitizer"
cp -n "$tool/sanitize.py" "$tool/example-map.json" .
mkdir results
python3 -I -B -S sanitize.py
```

Enter absolute paths at the prompts. Paths are hidden as you type. Use plain paths including any spaces, without quotes or shell escapes. In Finder, Option-Command-C copies the selected file's pathname. Paste only into your private Terminal. Use the full path to the new results folder for output. Never use a synchronized folder. No report path goes in the shell command.

The output is either `fictional-template.csv` or `fictional-template.xlsx`. Each run creates a new file with owner-only permissions. If that name already exists choose a fresh folder. The tool refuses source, mapping and result directories inside a detected Git working tree. It cannot detect every private workspace, sync agent or remote mount. It never deletes files. If a write is interrupted, treat any incomplete result as unsafe.

## CSV

Only the verified EQ-CSV-01 layout is supported. The header must match exactly.

```csv
symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
```

Use the original unquoted, printable ASCII CSV with LF line endings including a final LF. The tool checks row widths and discards all original records. It writes three new fictional buys, including two fills sharing one order and a separate 19-digit order. It preserves six fractional digits and the date and time spelling. It does not reproduce the original portfolio, row count, trade mix or identity relationships. Other CSV layouts, changed headings and quoted variants require local review. Do not rename unknown columns to force a match.

## XLSX

There is no assumed Zerodha workbook schema. Before running the command, inspect the workbook privately in a trusted offline viewer with macros, link updates, active content and automatic calculation disabled. Do not enable editing or external content. If safe inspection is impossible, stop.

Review every visible sheet name, the position of its table and every heading. Prepare a plain UTF-8 JSON file outside the project. Start with `example-map.json` **only as a fictional example**. Use an editor that does not sync files. Each visible sheet needs one object in workbook order. The header row number starts at one. Each column pair contains an exact generic heading and its fictional replacement role, beginning in column A.

```json
[
  {
    "header_row": 3,
    "columns": [
      ["Sample account", "account"],
      ["Example date", "date_cell"],
      ["Order reference", "order_id"],
      ["Execution reference", "trade_id"],
      ["Example price", "price"]
    ]
  }
]
```

**The labels you approve in this map will appear in the output.** Never put a person's name, client code, account number, date range, security or actual value into the mapping. If a heading contains private information, an unfamiliar field has unclear meaning or a role does not fit, stop and reconstruct a generic layout manually. Never include original sheet names. Only type `REVIEWED` after comparing the map with every visible sheet.

| Role                                          | Generated content                                        |
| --------------------------------------------- | -------------------------------------------------------- |
| account, text                                 | Fictional account token or generic fictional label       |
| symbol, isin                                  | Illustrative security tokens without identity guarantees |
| order_id, trade_id                            | Text identifiers, shared order and distinct executions   |
| exchange, segment, series, direction, auction | Fictional market example values                          |
| date, timestamp                               | ISO-style text date or timestamp without timezone        |
| date_cell                                     | Excel date with yyyy-mm-dd display                       |
| quantity, price                               | Numeric cells displayed with six fractional digits       |
| amount, integer                               | Fictional two-decimal number or whole number             |

The new workbook preserves the reviewed header row position, visible sheet sequence and column order. Generic names start at Template 1. Only reviewed headings and fresh examples are written. The tool omits preambles, source formatting, styles, formulas, cached values, comments, hidden sheets, hidden data, original properties, external links, macros, graphics and attachments. It creates new display formats. The rows illustrate structure only. Amounts do not establish broker accounting semantics.

Only simple tables with one contiguous header row of unique plain text labels are supported. Labels must start with an ASCII letter, contain at most 80 characters and use a restricted character set. Blank or formula headers, rich text headings, hidden columns, merged table cells, extra columns and unsupported worksheet relationships require manual review. Merged titles wholly above the table are discarded. Multi-section reports and complex layouts should be reconstructed manually. Old XLS, XLSM, PDF, standalone XML, encrypted files and unidentified formats are outside scope.

## Mandatory final review

- Keep the original closed. Inspect only the new result. Check the generic file and sheet names, all headings, every row, identifiers, dates, number formats and any text. Coincidental matches with real values are possible.
- For CSV use a plain-text viewer so long identifiers are not converted to numbers. Check every line. For XLSX check visible and hidden content, properties, author data, links, formulas and embedded items. An offline archive viewer can inspect the workbook parts. Expect a workbook, styles, worksheets, content types and internal relationships only. Do not re-save in an editor that adds personal metadata.
- If anything is unclear, do not share the file. A typed structural description can be safer. Keep the mapping, originals and private review notes local. Never copy files into the repository automatically. Any subsequent handoff is a separate owner decision.

## Limits and verification

The local tool limits input to 10 MiB, CSV to 50,000 records and workbook maps to 64 KiB. XLSX checks include 16 sheets, 128 mapped columns, a header in the first 100 rows, 1,000 archive entries, 50 MiB declared expansion and a 100-fold per-entry compression limit. Additional XML limits may reject legitimate large files. It reads selected XML parts in memory. Use only trusted exports. This is not a malware sandbox or a recovery system. It makes no backup, changes no backup settings and provides no financial import functionality.

Developers can run `python3 -B -S -m unittest -v` from the utility directory. Tests construct fictional inputs, including simulated private fields and workbook artifacts. File tests leave their fictional scratch files in an owner-only temporary folder under /tmp. No original reports are needed.
