# Golden files

The original tool has no JSON report. Its output is text on stdout and stderr, plus two CSV files. Each golden case is a list of command lines (`NAME.input.json`) and the output of the original for each line (`NAME.expected.json`): exit code, stdout, stderr, and the CSV files after an `export` step.

- `clean`: receive by plain number, bracket scan and raw scan; stock, pick, expiring, expired, adjust, export.
- `defects`: bad check digit, bad dates, bad quantities, expired donation (refused and quarantined), short pick with and without `--allow-short`, duplicate order, unknown barcode, missing reason.
- `edge`: day-00 dates, UPC-12 and GTIN-14 as one item, equal expiry tie-break by received date, no-expiry lot, lot that expires today, `--min-days`, adjust to zero, empty shelf filter, export.
- `demo`: the `demo` command.

The files came from a real run of the original (Python 3.14) on this synthetic data. The token `{DB}` in an input file stands for the data file name. Paths in the output use `/`; CRLF line ends are changed to LF before the compare. The test `tests/golden.test.js` replays each case against this port.
