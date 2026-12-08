# Pennyloom — agent instructions

Local-first Next.js app: bank statement CSV/XLSX in, one categorised CSV out, LLM on OpenRouter.

## Non-negotiables

- **CSV or XLSX in, CSV out.** One canonical export. Spreadsheets are flattened to CSV on upload (`src/lib/ingest/file-to-csv.ts`) before anything else touches them; no per-bank parsing code. No Beancount, no Fava, no `just`. Do not reintroduce them.
- **Docker is a packaging, not a pipeline.** The one supported image (`Dockerfile`, `docker-compose.yml`, published to `ghcr.io/sp1thas/pennyloom` from signed `v*` tags) runs the same app as `npm start`. Keep it non-root, working on a read-only root filesystem (writable only the `TXN_HOME` volume and tmpfs), with the healthcheck on `/api/health` (which reveals nothing beyond `{ ok }`) and compose publishing on `127.0.0.1`. No processing steps, sidecars or per-container data flow outside the app.
- **Parsers are data, never code.** No bank-specific module, class, or config file. A parser is an LLM-authored prose prompt plus a JSON spec, versioned per account. If a bank needs special handling, it belongs in the spec or in user notes.
- **Imports are deterministic.** Apply the stored spec. A model may author or repair a spec; it must not be in the row-by-row path of an import.
- **Dedup is by id.** Every transaction has a ULID `id` and a `fingerprint` (account + date + amount + normalised description), unique per account. Never insert without both. Never silently drop a possible duplicate: insert it, flag it as a suspect, let the owner decide.
- **The user decides.** No auto-accept by default. A rule is created `proposed`; only an `approved` rule may touch the ledger. Do not seed rules or categories nobody accepted.
- **Rules are prompts.** A rule is prose plus a compiled matcher, and must be testable against history (matches, conflicts, samples) before approval.
- **Taxonomy is fixed at the top.** COICOP 2018 under `Expenses`: division, group, class are immutable; only leaves may be added (`is_seed = 0`). Division 00 (`Expenses:Non-Consumption`) holds interest credited, direct taxes and transfers; `Expenses:Excluded` holds cash, loan principal and donations. Neither is consumption.
- **MCP is read-only.** The endpoint at `/api/mcp` exposes analysis and context; it must never gain a tool that writes to the ledger, approves a rule or confirms a transfer. Writes stay in the UI, where the owner approves them.
- **Context is user-authored.** Household and person facts are entered by the owner; never infer them from transactions or overwrite them from a model.
- **No real data in the repo.** No statements, exports, `db.sqlite`, or model transcripts. Data lives at `$TXN_HOME` (default `~/finance-data`), outside the repo and outside sync folders. Test fixtures must be synthetic.
- **Bank text stays verbatim.** `description` is what the bank printed; normalise only `counterparty`/`vendor`. Category paths are English.

## Layout

| path | responsibility |
| --- | --- |
| `src/db/schema.ts` | Drizzle schema; must match what the migrations build (`src/db/__tests__/migrate.test.ts`) |
| `src/db/backup.ts` | open the database (refuse newer schema, pre-migration snapshot, migrate), `VACUUM INTO` snapshots, retention, restore |
| `src/db/migrate.ts` | hand-written DDL, versioned via `PRAGMA user_version`; the source of truth. Change with the schema by appending a migration (never edit a released one) |
| `src/lib/parser/` | spec schema, deterministic applier, heuristics, normalisation, prose description, shareable parser files (`share.ts`) |
| `parsers/` | community parser files (prompt + spec, synthetic examples only), format and privacy checklist in its README |
| `src/lib/dedup.ts` | fingerprint and similarity keys |
| `src/lib/rules/` | matcher schema, evaluation, ordering, history tests, local proposals |
| `src/lib/transfers/` | cross-account pair matching (amount-exact, date window, scored) |
| `src/lib/context/` | budget windows and progress maths |
| `src/lib/mcp/` | MCP server, tools, resources, prompts (read-only) |
| `src/app/context/` | household, people and budget-cap screen |
| `src/lib/ai/` | OpenRouter client plus the three tasks: parser author, categoriser, rule compiler |
| `src/lib/server/` | DB-backed reads and mutations shared by pages and routes |
| `src/app/api/*` | mutations (route handlers) |
| `src/app/*/page.tsx` | server components reading the DB directly |

## Conventions

- Money is integer cents in the database and in code; format with `src/lib/format.ts`.
- Matched internal transfers are one movement, not spend plus income. Their legs carry `transfer_id`, live under `Equity:Internal-transfer`, and must be excluded from every total, rule application and analytics figure.
- Analytics is derived, never stored. `src/lib/analytics/aggregate.ts` must stay pure and covered by tests; new chart behaviour belongs in `src/components/charts/` (client) with plain serialisable props.
- All model output is zod-validated, retried once with the validation error appended, and constrained to existing category paths (`src/lib/ai/tasks.ts`).
- API routes answer `{ error }` with a non-2xx status. Client helpers in `src/lib/client.ts` throw `ApiError`.
- UI uses the primitives in `src/components/ui/primitives.tsx` and the theme tokens in `src/app/globals.css`. Dark only, no new design system.
- Any change to the export column list is a breaking change for downstream spreadsheets: append, never rename.

## Roadmap and project management

- Project management is hosted on GitHub: milestones (M0 to M6), issues and the repo's Project board. Nothing lives in another tool.
- `ROADMAP.md` at the repo root is the planning narrative behind them (assessment, milestones, security programme, commercial view). It is deliberately kept local and uncommitted. Never `git add` it.
- When the owner mentions the roadmap, a roadmap change or a product change (scope, priorities, dates, new or dropped features, decisions such as name, licence or pricing), reflect it as described in `ROADMAP.md`: update `ROADMAP.md` first, then mirror it on GitHub with `gh` (create, edit, move, relabel or close issues and milestones; keep the Project board in step). Say what changed on both sides.
- Finished work: close the matching issue and tick the item in `ROADMAP.md`. New work discovered while coding: open an issue under the right milestone and add it to `ROADMAP.md`.
- Issues are self-contained: the context, scope, acceptance criteria and milestone go directly in the issue body. Never link or mention `ROADMAP.md` in an issue or PR.
- Every issue is delivered as a pull request: one issue, one branch, one PR whose description says `Closes #<issue>`. No direct pushes to `main`; the issue closes when the PR merges. Keep PRs small and scoped to their issue; split anything larger into more issues first.
- A PR is ready when it has tests, updated docs, a CHANGELOG entry once one exists, and passing CI. Mention in the description which roadmap milestone it belongs to.
- Open a PR for each issue you work on. Merge only after the owner approves it and CI is green; never merge on your own initiative.
- If a roadmap item conflicts with a rule in this file, ask the owner, then change this file in the same change.
- Seeding issues from `ROADMAP.md` is done by a script kept outside this repo; it skips existing issues, so re-running is safe.

## Commands

```bash
npm run dev        # http://localhost:3000
npm test           # parser, values, dedup, rule engine
npm run typecheck
npm run build
```

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
