# Contributing

Thanks for helping. Please read this page and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) first. Report security problems privately as described in [SECURITY.md](SECURITY.md).

## Set up

Requirements: Node 20 or newer and a C++ toolchain (`better-sqlite3` builds a native module).

```bash
npm install
npm run dev        # http://localhost:3000
```

Data lives outside the repo at `$TXN_HOME` (default `~/finance-data`). See [README.md](README.md) for configuration.

## Before you open a pull request

```bash
npm test
npm run typecheck
npm run build
```

All three must pass.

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

## Good first contributions

Synthetic test fixtures for new bank formats, test coverage for untested areas, documentation fixes, and translations of the README.
