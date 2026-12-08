# Community parsers

Parsers that read one bank's statement export, shared as files. A parser is data, never code: a prose prompt that a person can audit, plus the JSON spec that Pennyloom applies deterministically. Import one in **Parsers → Import a parser file**, pick the account it is for, then upload a statement as usual. The import wizard offers the imported parser when it reads the file cleanly, and your first import with it approves it for that account.

## File format

One JSON file per parser, at most 64 KB:

```json
{
  "format": "pennyloom-parser",
  "version": 1,
  "name": "Bank name, export type",
  "prompt": "Prose description of how to read the file.",
  "spec": { "delimiter": ";", "columns": { "date": "...", "description": "...", "amount": "..." }, "dateFormat": "DD/MM/YYYY" }
}
```

- `format` and `version` must be exactly as above.
- `name` is optional, up to 120 characters: the bank and the export it reads ("Example Bank, CSV from online banking").
- `prompt` is required. Describe the delimiter, header row, which column means what, date and decimal formats, the sign convention and any rows to skip.
- `spec` must pass Pennyloom's parser spec validation (`parserSpecSchema` in `src/lib/parser/spec.ts`). Unknown keys are dropped. Any value under a key named like `pattern` or `regex` must pass the same guard as rule regexes (no nested repeats, no backreferences, at most 200 characters).

Files that are not JSON, are too large, have the wrong `format` or `version`, or fail validation are rejected with a message and nothing is stored.

Name contributed files `<bank>-<export>.json` in lower case with dashes, for example `example-bank-csv.json`.

## Privacy checklist

Pennyloom's **Export** already leaves out the sample header, header signature, notes, model and account details, and removes values seen in your statements, IBANs, account-number-like digit runs and the names you entered from the prompt. Still read the file before you open a pull request:

- [ ] No names of people, households or employers, in any script or capitalisation.
- [ ] No IBANs, account, card or customer numbers, even partial ones.
- [ ] No real transaction descriptions, merchants, amounts, balances or dates in the prompt. Use invented examples if you need one.
- [ ] The column names in `spec.columns` are the bank's generic headers, not a data row that was mistaken for the header.
- [ ] No `sampleHeader`, `headerSignature`, `notes`, ids or other extra keys.
- [ ] You tested it: imported it on a fresh account and imported a statement with it.

## Examples

Both are built from the synthetic fixtures in `fixtures/statements/`, and a test imports each one and reads its fixture with it:

- [`example-greek-windows-1253.json`](example-greek-windows-1253.json): Greek headers in windows-1253, semicolons, DD/MM/YYYY, `1.234,56` amounts and a running balance (`example-greek-windows-1253.csv`).
- [`example-debit-credit-semicolon.json`](example-debit-credit-semicolon.json): semicolons, separate debit and credit columns with decimal commas (`example-savings-2026-01.csv`).
