# Contributing

Thanks for helping. Please read this page and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) first. Report security problems privately as described in [SECURITY.md](SECURITY.md), never in a public issue.

The rules of the codebase (non-negotiables, layout, conventions, how UI strings work) are in [AGENTS.md](AGENTS.md). They apply to human contributors exactly as they apply to coding agents; this page does not repeat them, it tells you how to get a change in.

New here? Issues labelled [`good first issue`](https://github.com/sp1thas/pennyloom/labels/good%20first%20issue) are scoped so you can finish them without knowing the whole codebase. Most of them are bank parsers: see [Adding a bank parser](#adding-a-bank-parser) below. Comment on the issue before you start so two people do not do the same work.

## Set up

Requirements: Node 24 (22 is the minimum in `package.json`), git, and a C++ toolchain in case `better-sqlite3` has no prebuilt binary for your platform (Xcode command line tools on macOS, `build-essential` and `python3` on Debian or Ubuntu).

```bash
git clone https://github.com/sp1thas/pennyloom.git
cd pennyloom
nvm use 24                         # or any other way to get Node 24
npm ci                             # exact versions from package-lock.json
cp .env.example .env               # optional; every setting has a default
TXN_HOME=/tmp/pennyloom-dev npm run dev   # http://localhost:3000
```

- Point `TXN_HOME` at a throwaway folder while developing, so you never mix test data with your own ledger (the default is `~/finance-data`). Nothing under `TXN_HOME` is ever committed.
- The first visit asks you to set an app password. **Load demo data** on the Overview imports the synthetic fixtures without an API key, which is enough to click through most screens.
- AI features need an OpenRouter key or a local OpenAI-compatible server ([docs/llm-endpoints.md](docs/llm-endpoints.md)). You do not need either for parsers, tests or docs.

## Checks

Run all three before you push; CI runs the same:

```bash
npx tsc --noEmit         # or: npm run typecheck
npm run build
npm run test:coverage    # npm test while iterating; npx vitest run <name> for one file
```

**Coverage gate.** CI fails when coverage of the server-side code (`src/lib`, `src/app/api`, `src/proxy.ts`, `src/db`) drops below the thresholds in [`vitest.config.ts`](vitest.config.ts). Add tests with your change; raise the thresholds when coverage grows, never lower them to land a change.

### Writing tests

Tests live next to the code in `__tests__/` folders, mostly `src/lib/__tests__/` (vitest). Shared helpers are in `src/lib/__tests__/helpers.ts`:

- `useTempHome(name)` points `TXN_HOME` at a fresh temp folder; call it in `beforeAll` before importing anything that touches `@/db`, so every file gets its own SQLite database.
- `jsonRequest(method, path, body)` builds a same-origin request for calling a route handler directly; `routeParams({ id })` builds the `params` argument of dynamic routes. Sign-in and same-origin checks live in `src/proxy.ts` and are tested there.
- `mockOpenRouter(reply)` replaces `fetch` with a fake OpenRouter. Never call a real model: `src/test-setup.ts` makes any unstubbed `fetch` throw.
- `src/lib/__tests__/fuzz.test.ts` fuzzes the parser spec, spec application, value parsing and CSV decoding with fast-check. Runs are bounded so CI stays fast. Dig deeper locally with `FUZZ_RUNS=20000 npx vitest run fuzz`; replay a failure with the seed fast-check prints: `FUZZ_SEED=<seed> npx vitest run fuzz`. Turn every counterexample into a regression test.

### Database migrations

The schema lives in two places that must agree: hand-written migrations in `src/db/migrate.ts` (the source of truth) and the Drizzle schema in `src/db/schema.ts`. To change it:

1. **Append** a new entry to `MIGRATIONS` with the next version number. Never edit, reorder or delete a released migration: it has already run on people's databases.
2. Make the same change in `src/db/schema.ts`. `src/db/__tests__/migrate.test.ts` fails if the two disagree, and checks that upgrading from every older version ends identical to a fresh database.
3. Add the new migration's hash to the `released` map in that test. The test pins the first 12 hex characters of the SHA-256 of every migration's SQL, so an edit to a released migration fails CI; the failure message shows the hash to add for the new one.

Prefer settings or existing columns over a migration when you can; mention a migration in your pull request description.

### UI strings

Every user-facing string in `src/app` and `src/components` goes through the dictionaries, in **both** English (`src/lib/i18n/messages/en/`) and Greek (`src/lib/i18n/messages/el/`). The steps are in AGENTS.md, ["Adding UI strings"](AGENTS.md#adding-ui-strings). `i18n.test.ts` fails on a missing Greek key or mismatched placeholders, and `i18n-guard.test.ts` fails on hardcoded text. If you do not write Greek, add your best attempt and say so in the pull request; a reviewer will fix the wording.

## Pull requests

- **One issue, one pull request.** Start from an issue (open one if none exists) and say `Closes #<issue>` in the description. Keep it small and scoped to that issue; split anything larger into more issues first.
- Branch from `main` in your fork; never push to `main`.
- Add or update tests for behaviour changes, and update the README or docs in the same change.
- Add an entry under **Unreleased** in [CHANGELOG.md](CHANGELOG.md), in the section that fits (`Added`, `Changed`, `Fixed`, ...). Do not touch version headings; maintainers move entries at release time.
- Fill in the pull request template checklist. CI must be green, and review threads resolved, before a maintainer merges. Pull requests are squash-merged.
- **No real data anywhere in the diff.** No statements, exports, `db.sqlite`, names, IBANs, amounts, merchants or model transcripts from your own life. Fixtures are invented. This is the one rule that gets a pull request closed rather than reviewed.

### Commit style

Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `type: summary` in the imperative, lower case, no trailing period, for example:

```text
feat: N26 CSV parser
fix: keep the sign of refunds in debit/credit exports
docs: explain the statusFilter spec field
test: cover a missing balance column
chore(deps): bump vitest
```

Common types are `feat`, `fix`, `docs`, `test`, `refactor`, `chore` and `ci`. The squash-merge commit takes the pull request title, so give the pull request a title in the same style.

## Adding a bank parser

Pennyloom does not contain code for any bank. A parser is **data**: a JSON file with a prose prompt that a person can audit and a spec that Pennyloom applies deterministically (see "Parsers are data" in AGENTS.md). A community parser contribution is therefore three small files and no TypeScript beyond one test entry:

| file | what it is |
| --- | --- |
| `parsers/<bank>-<export>.json` | the parser file: format, name, prompt and spec ([parsers/README.md](parsers/README.md)) |
| `fixtures/parsers/<bank>-<export>.csv` | a short **synthetic** statement in the bank's export format |
| `src/lib/__tests__/community-parsers.test.ts` | one entry in `COMMUNITY_PARSERS` saying which fixture the parser reads and what it should get |

Use the same `<bank>-<export>` name for both files, lower case with dashes, for example `n26-csv.json` and `n26-csv.csv`.

### 1. Learn the format without sharing a statement

Look at an export from your own account, or the bank's public documentation, and write down only the **structure**: the delimiter, the encoding, any rows above the header, the exact header row, the date format, the decimal and thousands separators, how money out is shown (a minus sign, a separate debit column, a type column), and any footer or summary rows. Bank header names are generic and safe to copy; the rows below them are not.

Never commit, paste or attach a real statement, even a "redacted" one. If you do not have an account at the bank, ask on the issue for the header row and the format details; the [new bank parser](https://github.com/sp1thas/pennyloom/issues/new?template=bank_parser.yml) issue form asks reporters for exactly that.

### 2. Write a synthetic sample statement

Create `fixtures/parsers/<bank>-<export>.csv` by hand. Copy the real header row exactly (and any preamble rows above it, with invented values), then write 5 to 15 invented rows that exercise the format:

- at least one payment out and one payment in;
- every column the parser reads, including value date, balance or currency if it maps them;
- the awkward cases of this export: a thousands separator, a refund, a fee, a pending or declined row, a footer line, a quoted description containing the delimiter.

Invent every merchant, name, reference and amount (`CORNER GROCER`, `ACME PAYROLL`, `EXAMPLE GYM`). No real IBANs or card numbers, not even the bank's own format examples with real check digits: use runs of zeros. Save it as UTF-8 unless the encoding is the point of the parser; if the bank exports Latin-1 or windows-1252, say so in the prompt and keep the sample in UTF-8 (the test decodes the sample with the default auto-detection, which treats non-UTF-8 bytes as Greek).

### 3. Write the parser file

Copy one of the examples in `parsers/` (they are built from the synthetic fixtures) and edit it:

- `name`: the bank and the export it reads, for example `"N26, CSV export from the web app"`.
- `prompt`: prose for a human reader and for the model that may later repair the spec. Describe the delimiter, header row, which column means what, date and decimal formats, the sign convention, and any rows to skip. No real values.
- `spec`: the fields are listed in the [spec reference](parsers/README.md#spec-reference). Copy column names verbatim from the header. They are matched case-insensitively with whitespace collapsed, and a name that matches no header exactly falls back to a partial match, which can pick the wrong column. The date format must be one of the supported values; if the bank uses one that is not supported, stop and say so on the issue rather than working around it.

You can also let the app draft it: create an account in the dev server, upload your synthetic sample, adjust the draft spec the import wizard guesses from the header, import, then **Parsers → Export**. The export already strips private values, but read the file against the [privacy checklist](parsers/README.md#privacy-checklist) anyway.

### 4. Add the test entry

Add your files to `COMMUNITY_PARSERS` in `src/lib/__tests__/community-parsers.test.ts`:

```ts
"n26-csv.json": {
  fixture: "parsers/n26-csv.csv",
  rows: 8,
  first: { postedAt: "2026-01-02", amountCents: -2340, description: "CORNER GROCER" },
},
```

`rows` is the number of transactions the parser should read. If the sample has rows the parser skips on purpose (pending or declined rows dropped by `statusFilter`, a footer or totals line), add `skipped: <how many>`; blank lines do not count. `first` is the first transaction as Pennyloom stores it: ISO date, integer cents (negative for money out) and the description as printed (only runs of whitespace are collapsed). The test fails if a JSON file in `parsers/` has no entry, if the file does not validate, if the spec cannot read the sample, if it skips rows you did not declare, or if the count or first row differ. Then run:

```bash
npx vitest run community-parsers
```

If you need to check more than the first row (a refund, a fee, a skipped status), add a focused `it(...)` to the same file.

### 5. Document and open the pull request

- Add a line for your parser under **Examples** in [parsers/README.md](parsers/README.md): the file, and in a few words what is special about the format.
- Add a CHANGELOG entry under **Unreleased → Added**, for example `- Community parser: N26 CSV export (parsers/n26-csv.json).`
- Open the pull request with `Closes #<issue>`, tick the privacy checklist, and say how you checked the format (your own export, the bank's documentation, or details given on the issue).

## Test fixtures for the app itself

The synthetic statements in `fixtures/statements/` are used by tests across the app and by **Load demo data**. They are written by `scripts/generate-fixtures.mjs` (exceljs for the XLSX, a windows-1253 encoder for the Greek file). Change the data in the script, run `node scripts/generate-fixtures.mjs`, commit both the script and the outputs, and register a new file in `src/lib/fixtures/statements.ts` with its expected parse in `src/lib/__tests__/fixtures.test.ts`. Community parser samples do not go here; they live in `fixtures/parsers/` so the demo data stays small.

## Other good first contributions

Test coverage for untested areas, documentation fixes, clearer error messages, and Greek wording fixes in `src/lib/i18n/messages/el/`.

## Releasing (maintainers)

1. Move the **Unreleased** entries in [CHANGELOG.md](CHANGELOG.md) under the new version and merge that through a pull request.
2. Create a **signed, annotated** tag on `main` and push it:
   ```bash
   git tag -s v0.2.0 -m "v0.2.0"
   git push origin v0.2.0
   ```
   The signing key (GPG or SSH) must be added to GitHub as a signing key so the tag shows as verified.
3. The Release workflow checks that the tag is signed and verified, runs typecheck, tests, build and audit, and creates a **draft** GitHub Release with generated notes. Review the draft and publish it. Tags with a hyphen (for example `v0.9.0-beta.1`) become pre-releases.
