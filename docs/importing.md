# Importing statements

Pennyloom reads the CSV or Excel file your bank already gives you. There is no per-bank code: each account gets a **parser** that a model drafts once (or that the built-in heuristics guess), that you approve, and that then runs deterministically on every later statement.

## The import flow

1. **Upload** a CSV or XLSX with context: organisation, person, account type, currency, plus free-text notes for anything unusual about the file.
2. **Parse.** A heuristic first pass, plus an optional model pass, writes a versioned parser. You preview raw and parsed rows side by side, edit either half, and approve.
3. **Deduplicate.** Every row gets an id and a fingerprint, so re-importing an overlapping statement adds only what is new.
4. **Categorise** the new rows in Review: approved rules first, then merchant memory, then optional model suggestions, then you. See [rules.md](rules.md).
5. **Export** one CSV with stable ids and the category tree split into columns.

## Parsers are data, not code

A parser has two halves, stored together:

- `prompt`: a precise prose description of the file shape. This is the source of truth you audit and edit.
- `spec`: the machine form: delimiter, header row, column names, date format, decimal and thousands convention, sign convention, status filter, fee handling, description template.

Imports apply the spec deterministically, so they are free and reproducible: no model is in the row-by-row path. If a spec fails on a file (a missing column, too many unparseable dates), the import is blocked and the wizard offers to repair or regenerate it. A file with a changed header gets a new parser version; the previous one is archived.

The bootstrap guess (`src/lib/parser/guess.ts`) detects the delimiter, header, columns (Greek and English headers), date format and decimal convention without a model. A model, when you use one, refines that guess rather than starting from nothing. What is sent in that request is in [ai-data-flow.md](ai-data-flow.md).

## Spreadsheets and encodings

Spreadsheets are flattened to CSV on upload. The first non-empty sheet is used unless you pick another in the wizard's **Sheet** picker; real Excel dates become ISO dates; legacy `.xls` is refused with a clear message. From then on a spreadsheet and a CSV are the same file.

CSV text is decoded as UTF-8 when it is valid UTF-8 and as windows-1253 otherwise. If letters look wrong in the preview, the **Encoding** picker re-reads the file as UTF-8, windows-1253, ISO-8859-7 or windows-1252. The chosen sheet or encoding is what gets stored and imported.

## Sharing parsers

**Parsers → Export** downloads a parser as a small JSON file holding the prompt and the spec only: no sample rows, notes, model, ids or account details. Values seen in your statements, IBANs, account-number-like digit runs and the names you entered are replaced in the prompt, but read the file before sharing it.

**Import a parser file** adds one to an account as a draft after checking it (at most 64 KB, the right format and version, a valid spec, safe patterns). Community parsers, their format and a privacy checklist live in [`parsers/`](../parsers/README.md). Contributing one for your bank is described in the [contributing guide](contributing.md).

## Duplicates

- `fingerprint = sha256(account | date | amount | normalised description)`, unique per account.
- `similarityKey = account | date | amount` flags possible duplicates as **suspects**. A suspect is imported and shown to you; nothing is silently dropped.
- The same file is refused twice.
- Exports carry both `id` and `fingerprint`, so merging two exports is a union on `id`.

## Undoing an import

Deleting a statement (Accounts → **Delete**, or **Undo import** right after importing) removes its transactions and everything derived from them: decisions, categories and transfer pairs. Dedup is then re-evaluated for the account, so rows that had been skipped as duplicates of the deleted ones come back under their own statement. The same file can be uploaded again.

## Balance reconciliation

A statement can carry an opening and a closing balance. When the parser maps a balance column and the running balance agrees row by row, both are filled in from the file; otherwise type them on Accounts. Accounts then flags a **mismatch** (the transactions do not add up to closing minus opening), a **gap** (a statement's opening balance differs from the previous closing balance) and shows the running balance of each account.

## Transfers between accounts

A top-up from your current account to a card account is the same money twice: an outflow in one file and an inflow in another. `/transfers` proposes pairs (same amount, opposite signs, different accounts, within three days) with a score and the reasons. Confirming a pair moves both legs under `Equity:Internal-transfer`, and they stop counting as spend or income everywhere.

## Export

One CSV, UTF-8 with a BOM so spreadsheets read Greek text correctly:

`id, account_id, org, person, account_type, date, value_date, amount, currency, direction, description_raw, counterparty, vendor, category_path, coicop_division, coicop_group, coicop_class, coicop_leaf, confidence, status, source, rule_id, rule_prompt, statement_file, statement_row, fingerprint`

Amounts are signed decimal strings. Text cells that start with `=`, `+`, `-` or `@` are written with a leading `'` so a spreadsheet never evaluates bank text as a formula. Columns are only ever appended, never renamed.
