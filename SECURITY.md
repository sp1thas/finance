# Security policy

## Reporting a vulnerability

Please report vulnerabilities **privately** through GitHub: open this repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue or pull request for a suspected vulnerability, and do not include real bank data in a report; use synthetic examples.

What to include: affected version or commit, steps to reproduce, impact, and any suggested fix.

## What to expect

- Acknowledgement within 5 working days.
- An initial assessment (accepted, needs more information, or not a vulnerability) within 14 days.
- Coordinated disclosure: we aim to ship a fix and publish an advisory within 90 days of the report. If a fix needs longer we will tell you why, and we will credit you in the advisory unless you prefer otherwise.

## Supported versions

The project is in beta. The latest release (currently 0.9.0-beta.1) and the latest commit on `main` are supported; security fixes ship as a new pre-release rather than patches to older ones. Release images are signed with cosign and carry build provenance; see [RELEASING.md](RELEASING.md#verifying-a-release).

## Known dependency advisories

Releases fail on any high or critical `npm audit` advisory (`npm audit --audit-level=high` in the release workflow; CI runs the same for production dependencies). Fixable advisories are fixed, through an `overrides` entry in `package.json` when the fix is a compatible transitive bump (`unzipper` 0.12.5, `uuid` 11.1.1). As of 0.9.0-beta.1, `npm audit` reports 9 moderate advisories and nothing higher, from two root causes that have no non-breaking fix:

| advisory | path | why it is accepted |
| --- | --- | --- |
| [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) (moderate): glob's absolute `ignore` pattern bypassed when the `root`/`cwd` path contains braces | `exceljs` → `archiver` → `archiver-utils`/`zip-stream` → `glob` 7 (5 entries, production) | `archiver` is exceljs's workbook *writer*; Pennyloom only reads uploaded `.xlsx` files (`src/lib/ingest/file-to-csv.ts`), never writes one, and never passes paths or ignore patterns to glob. The fix needs glob 14 (a different API that archiver-utils cannot use) or the `npm audit fix --force` downgrade to exceljs 3.4.0, which is breaking. |
| [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) (moderate): esbuild's development server answers requests from any website | `drizzle-kit` → `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → `esbuild` ≤0.24 (4 entries, dev only) | Development dependency, not in the image or the production install. Pennyloom never starts esbuild's `serve` mode; drizzle-kit is used only by `npm run db:studio` and the schema drift test. The only offered fix downgrades drizzle-kit to 0.18, which is breaking. |

These are re-checked for every release. An exceljs release that drops `archiver` 5 or a drizzle-kit release without `@esbuild-kit` clears them.

## Scope and known limitations

Pennyloom is a local-first, single-user app. It binds to loopback by default and protects the UI and API with a single app password and a signed session cookie backed by a revocable server-side session. A fresh install's first password can only be set with a one-time setup code printed to the server log (or from `PENNYLOOM_PASSWORD`). Do not expose it to a network you do not control without HTTPS. Remaining hardening is tracked as open issues. Reports are welcome, in particular:

- authentication or authorisation bypass, session or CSRF weaknesses, and the MCP endpoint at `/api/mcp` (hashed named tokens, read-only scope, revocation, rate limit and audit log)
- unsafe handling of uploaded CSV/XLSX files (resource exhaustion, parser bugs)
- injection through bank text (CSV/formula injection in exports, prompt injection into the model calls)
- leakage of the LLM API key or of ledger data

Reviewers: the scope, claims to test, setup with synthetic data and a findings template are in [docs/review/brief.md](docs/review/brief.md), with the maintainers' own pre-review in [docs/review/internal-pre-review.md](docs/review/internal-pre-review.md).

Out of scope: vulnerabilities in third-party dependencies with no demonstrated impact on this app (please report those upstream), and social engineering.
