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

Ledgerlens is a local-first, single-user app. Today it is meant to run on a trusted machine and it has no login: do not expose its port to a network you do not control. Authentication, a loopback-only default and other hardening are tracked as open issues, so reports about the missing login itself are already known. Reports about anything else are welcome, in particular:

- authentication or authorisation bypass once login exists, and the MCP endpoint at `/api/mcp`
- unsafe handling of uploaded CSV/XLSX files (resource exhaustion, parser bugs)
- injection through bank text (CSV/formula injection in exports, prompt injection into the model calls)
- leakage of the LLM API key or of ledger data

Out of scope: vulnerabilities in third-party dependencies with no demonstrated impact on this app (please report those upstream), and social engineering.
