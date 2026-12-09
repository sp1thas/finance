# Contributing

Thanks for helping. Please read this page and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) first. Report security problems privately as described in [SECURITY.md](SECURITY.md).

## Set up

Requirements: Node 22 or newer and a C++ toolchain (`better-sqlite3` builds a native module).

```bash
npm install
npm run dev        # http://localhost:3000
```

Data lives outside the repo at `$TXN_HOME` (default `~/finance-data`). See [README.md](README.md) for configuration.

## Before you open a pull request

```bash
npm run test:coverage   # or npm test while iterating
npm run typecheck
npm run build
```

All three must pass. CI fails when coverage of the server-side code (`src/lib`, `src/app/api`, `src/proxy.ts`, `src/db`) drops below the thresholds in `vitest.config.ts` (statements 84%, branches 74%, functions 83%, lines 86%). Raise them when coverage grows; do not lower them to land a change.

### Writing tests

Tests live in `src/lib/__tests__/` (vitest). Shared helpers are in `src/lib/__tests__/helpers.ts`:

- `useTempHome(name)` points `TXN_HOME` at a fresh temp folder; call it in `beforeAll` before importing anything that touches `@/db`, so every file gets its own SQLite database.
- `jsonRequest(method, path, body)` builds a same-origin request for calling a route handler directly; `routeParams({ id })` builds the `params` argument of dynamic routes.
- `mockOpenRouter(reply)` replaces `fetch` with a fake OpenRouter. Never call a real model: `src/test-setup.ts` makes any unstubbed `fetch` throw.
- `src/lib/__tests__/fuzz.test.ts` fuzzes the parser spec, spec application, value parsing and CSV decoding with fast-check. Runs are bounded (300 per property, 8 s cap) so CI stays fast. Dig deeper locally with `FUZZ_RUNS=20000 npx vitest run fuzz`; replay a failure with the seed fast-check prints: `FUZZ_SEED=<seed> npx vitest run fuzz`. Turn every counterexample into a regression test.

Route handlers are called directly; sign-in and same-origin checks live in `src/proxy.ts` and are tested there.

## Workflow

- **One issue, one pull request.** Start from an issue (open one if none exists) and say `Closes #<issue>` in the pull request description. Keep it small and scoped to that issue; split anything larger into more issues first.
- Branch from `main`; do not push to `main` directly.
- Add or update tests for behaviour changes, and update the README or docs in the same change.
- Add an entry under **Unreleased** in [CHANGELOG.md](CHANGELOG.md).

## Rules that are not negotiable

The invariants in [AGENTS.md](AGENTS.md) apply to human contributors too. The most important:

- **No real data anywhere in the repo.** No statements, exports, `db.sqlite`, names, amounts or model transcripts. Test fixtures must be synthetic.
- Parsers are data (an LLM-authored prompt plus a JSON spec), never per-bank code.
- Imports are deterministic; a model is never in the row-by-row path.
- Money is integer cents. The MCP endpoint stays read-only.

Pull requests that break these will be asked to change.

## Test fixtures

Synthetic bank statements live in `fixtures/statements/` and are written by `scripts/generate-fixtures.mjs` (exceljs for the XLSX, a windows-1253 encoder for the Greek file). Change the data in the script, run `node scripts/generate-fixtures.mjs`, commit both the script and the outputs, and register a new file in `src/lib/fixtures/statements.ts` with its expected parse in `src/lib/__tests__/fixtures.test.ts`. Invent every name, merchant and amount.

## Good first contributions

Synthetic test fixtures for new bank formats, test coverage for untested areas, documentation fixes, and translations of the README.

## Releasing (maintainers)

See [RELEASING.md](RELEASING.md): bump the version and move the **Unreleased** entries in [CHANGELOG.md](CHANGELOG.md) under it through a pull request, then push a signed, annotated `v*` tag. The Release workflow does the rest (checks, signed multi-arch image, SBOM, GitHub Release with the changelog section as notes).
