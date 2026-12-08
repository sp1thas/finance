# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Docker: a multi-stage `Dockerfile` (Node 24 slim pinned by digest, better-sqlite3 compiled from source in the build stage, Next standalone output) that runs as a non-root user on a read-only root filesystem, with a `HEALTHCHECK` and a `/data` volume for `TXN_HOME`; `docker-compose.yml` publishing on `127.0.0.1` only with `read_only`, tmpfs, `cap_drop: [ALL]` and `no-new-privileges`; `.dockerignore`. A Docker workflow builds amd64 and arm64 on native runners for every PR and smoke-tests each image read-only (`scripts/docker-smoke.sh`); signed `v*` tags push the multi-arch image to `ghcr.io/sp1thas/pennyloom`. Dependabot bumps the base image. AGENTS.md no longer forbids Docker.
- `GET /api/health`: unauthenticated liveness check for containers that answers only `{"ok":true}` (503 `{"ok":false}` when the database cannot be opened).
- Import undo: delete a statement with its transactions and what derives from them (decisions, categories and approvals on those rows, transfer pairs), from Accounts or right after an import, with a confirmation, through an authenticated `DELETE /api/statements/:id`. A surviving transfer leg is released for pairing again, dedup is re-evaluated so overlap rows of other statements that had been skipped as duplicates come back, and analytics follow. Sheet picker for multi-sheet XLSX (within the existing workbook limits) and an encoding picker for CSV (auto, UTF-8, windows-1253, ISO-8859-7, windows-1252); the chosen sheet or encoding is what is stored and imported.
- Demo data and first run: **Load demo data** imports the synthetic fixtures through the real upload and import code, without an API key or any network call, with the rows pre-categorised as suggestions (source `demo`, no rules created). Demo accounts and statements are flagged in the database (`is_demo`, migration 7), carry a **Demo** badge, and **Remove demo data** deletes them with their transactions, transfer pairs and decisions in one confirmed action, leaving everything else alone. The Overview shows a first-run checklist (account, API key or local endpoint, first import) read from the ledger, a new Accounts page lists accounts with their statements, and Accounts and Import have empty states.
- Pluggable model endpoint ([docs/llm-endpoints.md](docs/llm-endpoints.md)): any OpenAI-compatible base URL (Settings → Model endpoint, or `LLM_BASE_URL`) replaces OpenRouter, so Ollama, LM Studio, llama.cpp or vLLM can run every AI task locally. OpenRouter stays the default and its requests are unchanged. The URL must be `http(s)` without credentials, query or fragment, and is rejected with a clear message otherwise; loopback and LAN hosts are allowed. The API key is optional for a custom endpoint (`LLM_API_KEY`); `OPENROUTER_API_KEY` is only sent to OpenRouter, moving the endpoint to another server clears the stored key, and requests never follow redirects. A server that rejects `json_object` mode is retried without it. Models without published pricing show "Pricing unknown" and their calls are logged with an unknown (`NULL`) cost.
- Backup and restore ([docs/backup.md](docs/backup.md)): consistent online snapshots of the whole database with SQLite `VACUUM INTO` into `$TXN_HOME/backups/` (owner-only permissions), on demand (Settings → Backups, `POST /api/backup`, `npm run backup`), on a schedule while the server runs (`PENNYLOOM_BACKUP_INTERVAL_HOURS`, default 24, keeping `PENNYLOOM_BACKUP_KEEP`, default 7) and automatically before any schema migration. `npm run restore -- <snapshot>` restores into an empty `TXN_HOME`, checks the file first, refuses while the app has the database open, and only replaces an existing database with `--force`, after saving it as a `pre-restore` snapshot. A JSON config backup of accounts, parsers, rules, custom categories and context can be downloaded and restored (Settings, `/api/backup/config`, or the scripts); restoring it only adds what is missing and validates parser specs and rule matchers.
- Pennyloom refuses to open a database whose schema version is newer than the code, with a message naming both versions, instead of risking it.
- Coverage gate in CI: `npm run test:coverage` (v8) fails below 84% statements, 74% branches, 83% functions and 86% lines of the server-side code, a few points under what was measured when the gate was added.
- Fuzz tests (fast-check, bounded runtime) for parser spec validation, spec application, amount and date parsing, CSV decoding with the windows-1253 fallback, and file ingestion.
- Test suites for the rules engine, `importParsedRows`, every API route (including unauthenticated 401/redirect, forged and expired sessions, and the same-origin check in the proxy), the MCP endpoint (auth, limits, every tool, resource and prompt), the export builder and the AI tasks against a mocked OpenRouter (retry, repair, errors, category constraints). A test setup makes any real network call fail.
- Synthetic bank fixtures in `fixtures/statements/` (checking CSV, an overlapping later export, a semicolon debit/credit savings CSV, a Greek-header windows-1253 CSV and an XLSX card statement) with transfers and duplicates, generated by `scripts/generate-fixtures.mjs`. Import tests run on each one, and `src/lib/fixtures/statements.ts` exposes them for seeding demo data.
- Schema drift guard: the hand-written migrations in `src/db/migrate.ts` are the single source of truth. A test builds a database from them and compares tables, columns, types, defaults, indexes and foreign keys with what `src/db/schema.ts` declares, so changing `schema.ts` without a migration fails CI. Further tests upgrade a database from every earlier `user_version` and check it ends identical to a fresh one with its rows intact, and pin released migrations so they cannot be edited in place.
- `docs/threat-model.md`: assets, actors, trust boundaries, exactly what is sent to OpenRouter, each threat mapped to its mitigation and issue, the exposed-server checklist and honest residual risks.
- AGPL-3.0 licence.
- SECURITY.md, CONTRIBUTING.md, CODE_OF_CONDUCT.md and this changelog.
- GitHub Actions: CI (typecheck, test, build, production `npm audit`) and CodeQL, with actions pinned by SHA.
- Dependabot for npm and GitHub Actions; issue forms and a pull request template.
- Release workflow: a signed tag `v*` builds, checks and creates a draft GitHub Release.
- Sign-in: first-run password setup (scrypt hash), signed `HttpOnly`/`SameSite=Strict` session cookie, same-origin (CSRF) checks on every state-changing route, login throttling, sign-out, and `PENNYLOOM_PASSWORD` for headless installs. The MCP endpoint keeps its own bearer token.

### Security
- Auto-accept now needs merchant memory: a suggestion is approved without review only when you have already approved that vendor under the same category (earlier AI auto-accepts do not count). First-seen merchants always wait for you, so injected bank text cannot get itself auto-approved. Transactions can be filtered by source (AI, rule, memory, manual) to review or undo what the AI decided.
- MCP endpoint: named, read-only bearer tokens stored only as SHA-256 hashes and shown once; revoke each individually (takes effect immediately); last-used time per token; a per-token rate limit (429 with `Retry-After`, default 120 a minute) and an audit log of calls (method and tool name, never arguments). The old single plaintext token is migrated to a hashed one and its plaintext deleted. Token creation and revocation sit behind the app sign-in.
- Uploads: the 6 MB cap is enforced while the request body streams in, so an oversized upload is never fully buffered. `.xlsx` archives are really inflated with a hard cap before parsing (50 MB total, 300 parts), which stops zip bombs and archives that lie about their size; workbooks over 20 sheets, 50,000 rows or 1,000,000 cells are rejected. `.xlsm` (macro) files are no longer accepted. Rejections return clear messages.
- Rule regexes are guarded against ReDoS: patterns over 200 characters, with nested or repeated unbounded groups, quantified alternation or backreferences are rejected with a clear validation error, and a regex only sees the first 1,000 characters of text. A stored rule that already holds an unsafe pattern simply stops matching.
- Unexpected server errors return a generic message with an error id (`Something went wrong (error id …)`); the full error is logged server-side under that id, so no stack, path or SQL text reaches the browser. Expected problems (validation, unsupported file type) keep their readable messages.
- CSV export neutralises formula injection: text cells starting with `=`, `+`, `-`, `@`, tab, CR or LF get a leading single quote, so a hostile bank description cannot run as a spreadsheet formula. Numeric columns are untouched.

### Fixed
- A UTF-8 statement that contains a literal U+FFFD character is no longer re-read as windows-1253 (which garbled every Greek letter in it); decoding now falls back only when the bytes are not valid UTF-8. Found by fuzzing.
- The heuristic spec guess no longer throws on odd files (a single column, an empty or unnamed header cell, more than 200 blank lines after the header); it returns a valid spec whose placeholder columns show up as a missing-column anomaly in the preview. Found by fuzzing.
- `schema.ts` now declares the `mcp_audit_at` index that the migrations already create.

### Changed
- `npm run dev` and `npm start` bind to `127.0.0.1` by default; the UI shows a warning banner when reached through a non-loopback host.
- Renamed the project from Ledgerlens to **Pennyloom** (package, UI, MCP server name, export file name).
- Documented the minimum Node version (22, required by better-sqlite3 13) and enforce it with `engines` and `.nvmrc`.
- README test description now matches the test suite; `.env.example` lists every environment variable the code reads.

### Security
- Override `unzipper` to 0.12.5 (zip-slip advisory GHSA-2756-j7rr-9464, reached through exceljs).
- Updated a transitive dependency (`cross-spawn`) to clear a critical advisory.

## [0.1.0]

Initial public release.
