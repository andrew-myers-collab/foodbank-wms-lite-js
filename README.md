# foodbank-wms-lite-js

[![ci](https://github.com/andrew-myers-collab/foodbank-wms-lite-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/foodbank-wms-lite-js/actions/workflows/ci.yml)

A small food bank often tracks stock on paper or in a spreadsheet. Food that expires first sits at the back of the shelf, and donations arrive with no lot or expiry record. This tool keeps stock by lot and expiry date in one local file. It takes donations by barcode scan, and it prints pick lists that use the first-expired-first-out rule. It runs on one computer, with no accounts and no internet.

This is the JavaScript (Node 22, no dependencies) port of `foodbank-wms-lite`, which is written in Python. It has the same rules, rule IDs, messages, rounding, and exit codes, and it gives the same output on the same data. The golden files in `golden/` come from the original.

This tool helps rotate stock. It does not decide whether food is safe to give out.

## Quick start
You need Node 22 or newer. There is nothing to install.

```
node bin/cli.js demo       # print the demo in the terminal
node --test                # run the tests
npm run demo               # same as the first line
```

Command line (`node bin/cli.js [--db FILE] [--today YYYY-MM-DD] <command>`):

```
receive --code TEXT --qty N [--expiry YYYY-MM-DD] [--lot TEXT] [--location TEXT] [--name TEXT] [--accept-expired]
pick --order ID --line CODE=QTY [--line ...] [--min-days N] [--allow-short]
stock [--location TEXT]
expiring [--days N]        (default 30)
expired
adjust --lot-id N --qty N --reason TEXT
export --out DIR           (stock.csv, pick_lists.csv)
demo
```

Exit codes: 0 = done, 1 = a stock rule stopped the action (for example short stock), 2 = bad input.

## Demo output (real run)
```
Demo Pantry, today Jun 01, 2026
Received 30 lots. Stock: 12 items.
Scan 200000000081 refused: The barcode number is not valid. Scan again or type the number.
Pick list ORD-1 (walking order)
  A-01  Demo Canned Beans   lot L-77  expires Jun 01, 2026   take 12
  A-01  Demo Canned Beans   lot L-80  expires Sep 30, 2026   take 8
Pick list ORD-2 (walking order)
  B-02  Demo Rice           lot R-20  expires Jan 31, 2027   take 10
  B-02  Demo Rice           lot R-10  expires Jan 31, 2027   take 5
  C-02  Demo Water          lot W-2   expires Jan 01, 2028   take 10
  (Demo Rice: R-20 and R-10 expire the same day; R-20 came in first, so it goes first.)
Order ORD-3 is short: Demo Baby Formula, wanted 20, have 14.
Expiring in 30 days: 5 lots. Expired: 1 lot.
```

## How the first-expired-first-out rule picks stock
For one item, the tool puts the lots in this order:
1. Earliest expiry date first. A lot with no expiry date goes after every lot that has one.
2. If two lots expire on the same day, the lot that came in first goes first.
3. If they also came in on the same day, lot code in text order, then the internal lot number.

A lot can be picked on day T only if it has stock, its status is `ok`, and its expiry date is not before T. With `--min-days D`, a lot also needs at least D days left. A lot that expires today can be picked when D is 0. An expired lot is never picked.

The tool takes from the first lot until it is empty, then from the next lot. If the lots run out, the line is short. Then nothing is saved, unless you add `--allow-short`. The printed list is sorted by shelf, then by the same order, so a volunteer walks the shelves once.

## Scanning
These inputs work in the `--code` option:
- Plain numbers: GTIN-8, UPC-A (12 digits), EAN-13, GTIN-14. The tool pads every number to 14 digits, so a UPC-12 and its GTIN-14 form are the same item.
- GS1 bracket text: `(01)00012345678905(17)271130(10)L42`.
- Raw GS1-128 or GS1 DataMatrix data, with the FNC1 character (ASCII 29) or `|` after the lot field. A leading `]C1` or `]d2` is removed.

AI 01 is the GTIN, AI 10 the lot, AI 15 the best-before date, AI 17 the expiry date. Dates are YYMMDD, year 2000 + YY. Day `00` means the last day of the month. A date you type in `--expiry` replaces the date from the scan.

## Design notes
- One local file, no server, no dependency. `node:fs` only.
- Moves are the truth. A lot's quantity changes in one function (`move` in `src/core.js`), which also writes the move. A test checks that the quantity equals the sum of moves for every lot.
- One action, one save. Each action checks its input first, then changes the data in memory, then writes the file once (to a temp file, then a rename). A refused action never changes the file.
- Modules: `gs1.js` (scan parse), `fefo.js` (order and allocation), `core.js` (actions and reports), `store.js` (file), `cli.js` (options and printing), `demo.js` (synthetic data).
- Messages use plain words. Volunteers never see table names, error codes or stack traces.
- The demo works in memory. It never opens your data file.

## Differences from the original
- Storage: a JSON file (default `fbwms.json`) in place of SQLite (`fbwms.db`). The original needs the Python `sqlite3` module; Node 22 has only an experimental SQLite module, so the port avoids it. A data file of one tool does not open in the other.
- Left out: the web page (`start.py`, `fbwms/web.py`, the `/api/` routes) and the sample-data script. The commands, rules, and messages of the command line are all ported.
- Option parsing is hand written. Usage errors give exit code 2 and the text "Problem with the command: ...", but the wording after it differs from Python `argparse`. Abbreviated option names (for example `--acc`) are not accepted.
- `--today` and `--expiry` accept only `YYYY-MM-DD`. The original also accepts other ISO 8601 forms that Python reads.
- Quantities are JavaScript numbers. Values above 9007199254740991 are not supported.
- A missing data file is created on the first command, also for read commands, like the original. A file that is not a data file gives exit code 2.
- CSV files use CRLF line ends, like the original.

## Tests
```
node --test
```
50 tests: barcode and dates, pick order (with a 200-case seeded random check), receive, pick, reports, command line exit codes, the demo, and 4 golden cases (`golden/`) replayed from the original's output.

## Limits
- One site, one computer. No user accounts, no network access, no label printing.
- No recall lookup, no cold-chain data, no accounting.
- Only the AIs 01, 10, 15 and 17 are read. Other AIs in a scan are refused.
- Years are 2000 to 2099 for scans.
- Two programs that write the same data file at the same time can lose a change. Use one at a time.

## References
- GS1 General Specifications: GTIN check digit, AI 01, 10, 15, 17 and the day-00 date rule. Check gs1.org for the current release.
- First-expired-first-out is a general stock rotation practice. No standard is claimed.

## Synthetic data
All data is synthetic. "Demo Pantry", the item names, lot codes and barcodes are made up. The demo barcodes use the GS1 restricted-circulation prefix 2, so they do not match a real product. The tool stores no donor names.

## License
MIT. See `LICENSE`.
