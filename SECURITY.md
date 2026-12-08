# Security policy

## Reporting a vulnerability

Please report vulnerabilities **privately** through GitHub: open this repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue or pull request for a suspected vulnerability, and do not include real bank data in a report; use synthetic examples.

What to include: affected version or commit, steps to reproduce, impact, and any suggested fix.

## What to expect

- Acknowledgement within 5 working days.
- An initial assessment (accepted, needs more information, or not a vulnerability) within 14 days.
- Coordinated disclosure: we aim to ship a fix and publish an advisory within 90 days of the report. If a fix needs longer we will tell you why, and we will credit you in the advisory unless you prefer otherwise.

## Supported versions

The project is pre-beta. Only the latest commit on `main` is supported until the first beta release; after that, the latest minor release.

## Scope and known limitations

Pennyloom is a local-first, single-user app. It binds to loopback by default and protects the UI and API with a single app password and a signed session cookie. Do not expose it to a network you do not control without HTTPS. Remaining hardening is tracked as open issues. Reports are welcome, in particular:

- authentication or authorisation bypass, session or CSRF weaknesses, and the MCP endpoint at `/api/mcp` (hashed named tokens, read-only scope, revocation, rate limit and audit log)
- unsafe handling of uploaded CSV/XLSX files (resource exhaustion, parser bugs)
- injection through bank text (CSV/formula injection in exports, prompt injection into the model calls)
- leakage of the LLM API key or of ledger data

Out of scope: vulnerabilities in third-party dependencies with no demonstrated impact on this app (please report those upstream), and social engineering.
