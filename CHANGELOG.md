# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- AGPL-3.0 licence.
- SECURITY.md, CONTRIBUTING.md, CODE_OF_CONDUCT.md and this changelog.
- GitHub Actions: CI (typecheck, test, build, production `npm audit`) and CodeQL, with actions pinned by SHA.
- Dependabot for npm and GitHub Actions; issue forms and a pull request template.
- Release workflow: a signed tag `v*` builds, checks and creates a draft GitHub Release.

### Changed
- `npm run dev` and `npm start` bind to `127.0.0.1` by default; the UI shows a warning banner when reached through a non-loopback host.
- Renamed the project from Ledgerlens to **Pennyloom** (package, UI, MCP server name, export file name).
- Documented the true minimum Node version (20.9) and enforce it with `engines` and `.nvmrc`.
- README test description now matches the test suite; `.env.example` lists every environment variable the code reads.

### Security
- Updated a transitive dependency (`cross-spawn`) to clear a critical advisory.

## [0.1.0]

Initial public release.
