# ean-why

You upload a catalogue to a marketplace and half the rows come back with "invalid product ID". `ean-why` reads the CSV first, checks every barcode, and says why each one will be rejected and what to write instead. Offline, one small Node.js tool, zero dependencies.

```
$ ean-why examples/broken.csv
10 rows, barcode column "ean", examples/broken.csv

ERROR   line 3  [excel-scientific]
        "8.437E+12" is a rounded number: the spreadsheet dropped the last 9 digits
        Fix: the digits are gone from this file; copy the code again from the source and format the column as text before pasting

ERROR   line 4  [bad-check-digit]
        "8437000001035" fails the check digit: it ends in 5, the other digits give 4
        Fix: one digit is wrong or two are swapped; compare it with the product label

ERROR   line 8  [lost-leading-zeros]
        "12345000010" has 11 digits: the zeros at the start were dropped
        Fix: write "012345000010" and format the column as text
...
7 errors, 2 warnings
3 rows can be repaired without guessing: add --write fixed.csv
```

(Shortened: the full output lists all nine.)

## Why

Spreadsheets treat a barcode as a number. They round it (`8.437E+12`), drop the zeros at the start, or add `.0`. The file still looks fine, and the marketplace only tells you after the upload, one row at a time. The tool finds the damage before the upload.

## Install

Needs Node.js 18 or newer.

```
git clone https://github.com/gitwithkamran/ean-why
cd ean-why
node bin/ean-why.js path/to/catalogue.csv
```

Or run `npm link` inside the folder, then use `ean-why` anywhere. It is not published on npm.

## Use

```
ean-why <catalogue.csv> [--column name] [--write fixed.csv] [--strict] [--json]
```

- `--column`: the barcode column. Without it the tool looks for a column named `ean`, `gtin`, `upc`, `barcode`, `código de barras`, `external_product_id` or `product_id`.
- `--write`: save a copy with the repairs that need no guessing. The other columns are copied as they are.
- `--strict`: warnings also make it fail.
- `--json`: print the result as JSON.

Commas, semicolons, tabs and `|` are detected from the first line. Exit code: `0` no errors, `1` problems found, `2` it could not run.

## What it checks

| Rule | Problem | Repaired by `--write` |
|---|---|---|
| `excel-scientific` | the code became a number like `8.437E+12` | only when every digit is still there |
| `lost-leading-zeros` | 9 to 11 digits, valid once the zeros are back | yes |
| `decimal-tail` | the code ends in `.0` | yes |
| `separators` | spaces, dots or hyphens inside the code | yes |
| `bad-check-digit` | the last digit does not match the others | no: the tool cannot know which digit is wrong |
| `bad-length` | not 8, 12, 13 or 14 digits | no |
| `not-digits` | letters or other characters (for example an ASIN in the barcode column) | no |
| `duplicate` | the same barcode on two rows (`012345000010` and `0012345000010` count as the same) | no |
| `empty` (warning) | no barcode | no |
| `in-store-prefix` (warning) | starts with 2, the range shops use for their own labels | no |

A repair is only offered when the repaired code passes the check digit.

## Sample data

`examples/good.csv` and `examples/broken.csv` are invented: the products, SKUs and barcodes are made up for the tests. The barcodes pass the check-digit rule, which says nothing about who owns them.

## Limits

- It checks the form of a barcode, not whether it exists. A code can pass here and still be rejected because it is not registered with GS1 or belongs to another brand.
- It does not know each marketplace's own rules (for example which categories need a barcode).
- It reads CSV text files in UTF-8, not `.xlsx`.
- A wrong digit that happens to give a valid check digit is not found. The check digit catches every single wrong digit and most swapped pairs, not all.
- Rows that differ only in barcode format are reported as duplicates even when you meant them to be the same product listed twice.

## How it was tested

- 13 automated tests (`node --test`): check digits for EAN-8, UPC-A, EAN-13 and GTIN-14, each rule, CSV parsing with semicolons, quotes, Windows line ends and a byte-order mark, and the command line with its exit codes.
- CI runs them on Linux and Windows with Node.js 18, 22 and 24, then runs the tool on both example files.
- Run by hand on the two example files.
- Not tested: real marketplace exports, files over a few megabytes, encodings other than UTF-8.

## How this was built

Written with an AI coding agent (Claude) from my description of the problem. The rules cover the usual ways a spreadsheet damages a barcode. The agent wrote the code and the tests, and the tests were run before publishing.

## License

MIT
