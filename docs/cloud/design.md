# Cloud design (draft)

**Status:** draft for review, M6 (Cloud validation). No cloud code exists or is written in this window. Whether any of this gets built is decided at the go/no-go gate, [sp1thas/pennyloom#44](https://github.com/sp1thas/pennyloom/issues/44). This page is the input to that decision, not a commitment.

**Conventions.** Every external claim links to its source, read on 2026-12-09. Prices are list prices excluding VAT as shown on the provider's page on that date; where a page could not be read or did not show the figure, the value says **not verified**. Anything we have not decided or measured is marked **open** and collected in [Open questions](#open-questions).

## Goals and non-goals

Goals:

- A hosted Pennyloom for households who will not run a server: sign in, upload a statement, get the same categorised CSV and reports.
- **The same app.** The hosted service runs the code in this repository with the same non-negotiables ([AGENTS.md](https://github.com/sp1thas/pennyloom/blob/main/AGENTS.md)): CSV or XLSX in, one CSV out; deterministic imports; the user approves rules; MCP is read-only.
- **Isolation by construction.** One SQLite file per household, so a query bug cannot read another household's rows.
- **EU only.** Compute, storage, backups and (where possible) model inference stay in the EU/EEA.
- **Leaving is a download.** A household can take its whole database with it, as the existing snapshot format, and run it on a self-hosted install.

Non-goals:

- **Self-hosting stays first-class and free.** The licence stays AGPL-3.0 ([LICENSE](https://github.com/sp1thas/pennyloom/blob/main/LICENSE)). No feature is held back from the self-hosted build; the hosted service sells operation, not code. The AGPL obliges us to offer the source of what we run, including any hosting glue, to users of the service.
- No shared multi-tenant schema (`household_id` columns in one database).
- No own PSD2 licence and no bank scraping. Bank sync is CSV first; a licensed aggregator (for example Enable Banking) is a later, separate decision with its own DPIA update. **Open:** aggregator choice, contract and pricing are not researched here.
- No write tools on MCP, no auto-accept by default, no model in the row-by-row import path, hosted or not.
- No multi-region active-active. One EU region, with off-site backups in a second EU location.

## Architecture

```
            browser / MCP client
                    │ HTTPS
                    ▼
     ┌──────────── edge (TLS, rate limit, WAF rules) ───────────┐
     │                                                          │
     ▼                                                          ▼
  identity service (OIDC sign-in, accounts,            app workers (this repo's Next.js app,
  household membership, OAuth AS for MCP)              one request = one household)
     │  control DB (SQLite or Postgres:                     │  opens /data/tenants/<hh>/db.sqlite
     │  accounts, households, routing, billing)             │  with that household's key
     └──────────────────────────────────────────────────────┘
                    │                                       │
                    ▼                                       ▼
          KMS / secrets store                     Litestream ──▶ EU object storage
          (per-household keys, wrapped)            (WAL shipping, PITR)  (second location)
                                                            │
                                                            ▼
                                   OpenRouter (ZDR enforced, per-household spend cap)
```

### Tenancy: one SQLite file per household

The app already keeps everything for one household in one file, `$TXN_HOME/db.sqlite`, with hand-written migrations tracked by `PRAGMA user_version` (`src/db/migrate.ts`), WAL mode and consistent `VACUUM INTO` snapshots (`src/db/backup.ts`). The hosted design keeps that unit: **a household is a database file**. People who share a household sign in to the same file; there is still no per-person permission model inside it (the self-hosted threat model says "anyone who signs in sees everything", and that stays true within a household).

Why not one shared database: a missing `WHERE household_id = ?` is the classic multi-tenant leak. With one file per household, the process holds a handle to exactly one household's data while serving a request, deletion is deleting a file plus its backups, and export is the snapshot the app already makes.

Costs of the choice: migrations run across many files (below), cross-household analytics are impossible by design (acceptable, we want none), and connection handling needs a small cache of open handles.

### Routing

- The control database maps `account → household → shard` (`shard` = the host and volume holding the file). The household id is a ULID, never derived from an email or name.
- After sign-in the session (see [Identity](#identity-and-sessions)) carries the household id. Every request resolves the database path from the session on the server, never from a URL or header the client controls.
- An app worker keeps an LRU of open handles (**open:** size, measured on real hardware). A request opens the file, runs, and leaves the handle in the cache; idle handles close after a timeout.
- `getDb()` today returns one process-wide handle. Hosting needs it to take the household from request context (for example `AsyncLocalStorage`). That refactor is the main code change, and it must keep the self-hosted path a single household with no behaviour change. **Open:** whether to fork the entry point or make the self-hosted install "one household named default".

### File layout

```
/data/tenants/<household-ulid>/
  db.sqlite            # the ledger, encrypted (see below)
  db.sqlite-wal        # WAL, same key
  statements/          # stored statement CSVs, if kept outside the DB
  backups/             # local pre-migration / pre-restore snapshots, short retention
```

One directory per household makes quotas (`du`), deletion (`rm -r` plus backup purge) and Litestream directory replication straightforward. Litestream can replicate every database matching a pattern under a directory, recursively, and with `watch: true` picks up databases created after start ([Litestream: replicating a directory](https://litestream.io/guides/directory/)). No maximum count is documented there; **open:** behaviour with thousands of files in one process, to be load-tested.

### Encryption at rest, per household

Three layers, each answering a different threat:

1. **Volume encryption** (provider disk encryption or LUKS on the host): protects against lost or decommissioned disks. Necessary, not sufficient, because anyone with host access sees plaintext.
2. **Per-household database encryption.** Each household's file is encrypted with its own data key, for example with SQLCipher ([zetetic.net/sqlcipher](https://www.zetetic.net/sqlcipher/)) or the SQLite Encryption Extension ([sqlite.org/see](https://sqlite.org/see)). The data key is wrapped by a key-encryption key held in a KMS or secrets store and is unwrapped only into the memory of the worker serving that household. **Open:** the app uses `better-sqlite3`; which encrypted build works with it (and with Litestream, which reads WAL pages) is not verified. If Litestream cannot ship encrypted pages, the replica must be encrypted separately (layer 3) and this layer limited to the primary.
3. **Encrypted backups.** Objects in object storage are encrypted before upload or with provider server-side encryption. Hetzner's object storage, for example, lists server-side encryption as optional, not on by default ([Hetzner Object Storage](https://www.hetzner.com/storage/object-storage/)). Litestream's own encryption support in current versions is **not verified**.

**Crypto-shredding for deletion:** destroying a household's wrapped data key makes every copy of its file, including backups we have not yet purged, unreadable. Deletion then does not depend on every backup being found.

The self-hosted residual risk "plaintext at rest" ([threat model](../threat-model.md#residual-risks)) does not carry over to the hosted service: there it must be closed.

### Backups and point-in-time recovery

- **Continuous replication:** Litestream ships WAL changes to object storage, compacts them into levels, takes a full snapshot every 24 hours by default, and restores to a point in time from the newest snapshot plus later changes ([Litestream: how it works](https://litestream.io/how-it-works/)). Restore points are file-boundary granular and coarsen over time, as that page explains.
- **Target (open, to be confirmed):** RPO under 1 minute, RTO under 1 hour for one household, PITR window 7 days, daily snapshots kept 30 days.
- **Where:** an EU object store in a different location from the primary (for example primary in Nuremberg, replica in Helsinki, or a second provider entirely).
- **Existing snapshots stay.** The app's `pre-migration` and `pre-restore` snapshots keep working per household and remain the user-facing restore, while Litestream is the operator's disaster recovery.
- **Restore drills:** a scheduled job restores a random household to a scratch volume, runs `PRAGMA quick_check` and the schema version check, and alerts on failure.

### Migrations across many files

Migrations are per file already: `openDatabase` refuses a newer schema, takes a `pre-migration` snapshot and runs pending migrations, each in its own transaction (`src/db/backup.ts`, `src/db/migrate.ts`). For many files:

- **Lazy plus sweep.** A file is migrated when first opened by the new version (current behaviour) and a background sweep migrates idle households in batches, so no household sits on an old version for long.
- **Expand/contract only.** Because old and new workers coexist during a rollout, a release's migration must be readable by the previous release (additive columns and tables). Destructive changes take two releases. The append-only, hash-pinned migration rule (`src/db/__tests__/migrate.test.ts`) already prevents editing released migrations.
- **Canary.** Migrate a small, internal set of households first; stop the sweep on the first failure. A failed file stays on its pre-migration snapshot and is reported, not retried in a loop.
- **Version tracking.** The control DB records each household's `user_version` so the operator can see the spread.

### Noisy neighbours

Per household, enforced in the worker and the edge:

| Resource | Limit (proposed, **open**) | Existing mechanism |
| --- | --- | --- |
| Upload size and spreadsheet size | the self-hosted caps | streaming size cap, inflation and row/cell limits (threat model T7) |
| Database size | e.g. 500 MB, warn at 80% | none; new |
| Request rate | per household and per IP at the edge | login throttle is process-wide today (to be made per account) |
| MCP calls | per token per minute | `PENNYLOOM_MCP_RATE_LIMIT`, default 120/min (docs/mcp.md) |
| Model spend | monthly cap per household | none; see [LLM routing](#llm-routing) |
| Statement imports, rule history tests | concurrency 1 per household | none; new |
| CPU time per request | timeout and kill | none; new |

The regex guard (T6) and the size caps already bound the expensive paths; the hosted service adds a per-household queue so one household's large import cannot occupy every worker.

## EU hosting options

A first shortlist, all EU-headquartered with EU data centres. Figures are what the pages showed on 2026-12-09.

| | Hetzner (DE) | Scaleway (FR) | OVHcloud (FR) |
| --- | --- | --- | --- |
| EU locations | Falkenstein, Nuremberg (DE), Helsinki (FI) ([cloud](https://www.hetzner.com/cloud)) | Paris, Amsterdam, Warsaw (**not verified**: pricing pages answered 403) | several EU regions incl. 3-AZ (**not verified**: regions page not read) |
| Smallest shared VM | from €5.49/month, "Regular Performance" ([cloud](https://www.hetzner.com/cloud)); exact vCPU/RAM not shown on that page | **not verified** | **not verified** (prices page truncated) |
| Object storage | €6.49/month base incl. 1 TB storage and 1 TB egress; overage €0.0087 per TB-hour ([object storage](https://www.hetzner.com/storage/object-storage/)) | One Zone about €0.0075/GB-month, Multi-AZ about €0.0146/GB-month, 75 GB egress free then €0.01/GB (**not verified**: from a search summary of [scaleway.com/en/pricing/storage](https://www.scaleway.com/en/pricing/storage/), page itself answered 403) | egress and API calls not charged ([object storage](https://www.ovhcloud.com/en/public-cloud/object-storage/)); per-GB price **not verified** |
| Server-side encryption on object storage | optional, not default ([object storage](https://www.hetzner.com/storage/object-storage/)) | **not verified** | **not verified** |
| Managed KMS | **not verified** | **not verified** | **not verified** |
| DPA / sub-processor list | **open**: to be read and attached before choosing | **open** | **open** |

Initial lean (**open**, decided at #44): Hetzner for compute and primary object storage because of price and simplicity, with backups replicated to a second provider (Scaleway or OVHcloud) so that one provider's account suspension does not take the backups with it. The missing KMS on a budget provider is the main gap; the fallback is a small self-run secrets service (for example Vault or OpenBao) whose own key is held offline by the operator.

## Identity and sessions

- **Sign-in:** OAuth 2.0 / OpenID Connect with a small set of providers plus email magic links, through the identity service. No passwords stored by us if avoidable. **Open:** which providers (and whether a US identity provider as a sub-processor is acceptable; an EU-hosted OIDC server such as a self-run Keycloak or Zitadel avoids that).
- **Sessions reuse the #116 model.** Today the cookie carries a signed token with a random session id, and the `sessions` table stores only SHA-256 of that id with created, last-seen and expiry times and a short browser summary; deleting the row ends the session even for a copied cookie (`src/lib/auth/sessions.ts`, migration 9). Hosted, the same table moves to the control DB with an `account_id` and `household_id` column, so "sign out everywhere", a membership change and account deletion revoke every session at once. Cookie stays `HttpOnly`, `SameSite=Strict`, and always `Secure`.
- **Additions over self-hosted:** an idle timeout (the self-hosted 7-day session has none), re-authentication before destructive actions (export, delete, member changes), and optional WebAuthn as a second factor.
- **Households and members:** an account can belong to one or more households; an owner invites members by email. Membership lives in the control DB, never in the household file.

### OAuth for MCP

Self-hosted MCP uses named bearer tokens stored as SHA-256 hashes (docs/mcp.md). Hosted, MCP moves to OAuth following the MCP authorization specification ([modelcontextprotocol.io, Authorization, 2025-06-18](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization)). In its terms:

- `/api/mcp` is an **OAuth 2.1 resource server**; the identity service is the **authorization server**.
- The MCP server **must** publish OAuth 2.0 Protected Resource Metadata (RFC 9728) with its `authorization_servers`, and answer `401` with a `WWW-Authenticate` header pointing at it (spec, "Authorization Server Location").
- The authorization server **must** publish Authorization Server Metadata (RFC 8414) and **should** support Dynamic Client Registration (RFC 7591) so clients can register without manual setup (spec, "Dynamic Client Registration").
- Clients use **PKCE** and send the **`resource`** parameter (RFC 8707) naming our canonical MCP URI in both the authorization and token requests (spec, "Resource Parameter Implementation", "Authorization Code Protection").
- The server **must** validate that each token was issued for it as audience and **must not** accept or pass through other tokens (spec, "Token Handling", "Access Token Privilege Restriction").
- Short-lived access tokens, rotated refresh tokens for public clients (spec, "Token Theft").

Pennyloom-specific rules on top:

- The consent screen names the household and says the access is **read-only**; the only scope is a read scope. MCP stays read-only regardless of scope.
- A token is bound to one household. A person in two households authorises each separately.
- The existing per-token rate limit and audit log (method and tool name, no arguments) carry over, keyed by OAuth client and grant.
- Granted clients are listed under Settings with last use and a revoke button, as tokens are today.
- **Open:** the spec version current at build time must be re-read; the version cited here is 2025-06-18.

## LLM routing

Self-hosted users bring their own OpenRouter key or local endpoint ([llm-endpoints.md](../llm-endpoints.md)). Hosted:

- **Zero data retention enforced.** Requests go to OpenRouter with ZDR enforced at account level and `provider.zdr: true` per request as a second guard. OpenRouter defines ZDR as no routine storage of prompts or responses after processing, restricts routing to endpoints with such a policy, assumes retention when it cannot confirm one, and lets the per-request flag enable but never disable an account-level requirement ([OpenRouter: Zero Data Retention](https://openrouter.ai/docs/features/zdr)).
- **ZDR caveats to disclose** (same page): self-serve accounts allow "Safety Retention" endpoints by default (no training, but abuse-monitoring retention) unless turned off, so the hosted account must disable it; implicit provider prompt caching is not counted as retention; from 27 October 2026 all inference including ZDR traffic is screened in flight for CSAM and flagged content may be kept for review. Tools and plugins (web search) are outside ZDR; Pennyloom uses none.
- **EU processing.** OpenRouter offers regional processing at `eu.openrouter.ai` on Business and Enterprise plans, where prompts and completions are processed in that region and do not leave it ([OpenRouter: provider logging](https://openrouter.ai/docs/guides/privacy/provider-logging)). Without that plan, inference may leave the EU, which the DPIA and the transfer mechanism must cover. **Open:** plan cost, and whether OpenRouter offers a DPA and what it lists as its own sub-processors (the pages read do not say what OpenRouter itself logs by default).
- **Model providers are sub-processors** (via OpenRouter). The allowlist (`OPENROUTER_MODEL_ALLOWLIST`, `src/lib/ai/client.ts`) is fixed by the operator to models whose endpoints are ZDR-eligible; the sub-processor list names the upstream providers.
- **Redaction on by default** in the hosted service (`docs/ai-data-flow.md`): IBANs, account numbers and entered names are replaced before sending. The preview of the exact request body and its cost stays, unchanged.
- **Per-household spend caps.** Every call is already recorded with tokens and `cost_usd` in `llm_calls`. Hosted, the worker checks the household's month-to-date cost before sending and refuses over the cap (the UI already shows the estimate first). The plan includes a monthly allowance; above it the household either waits for next month or raises its own cap. OpenRouter keys can also be issued per household with a credit limit as a second guard (**not verified**: per-key limits not read for this draft).
- **BYOK on the cheap tier:** a household may supply its own OpenRouter key, in which case its retention settings apply and it is the household's own processor relationship; the DPA says so.

## GDPR

### Roles

- **Households are the controllers** of the data they upload about themselves and their members; for purely personal or household activity the household exemption (GDPR Art. 2(2)(c)) may apply to them, but not to us.
- **Pennyloom (the operating entity) is a processor** for ledger content processed on the household's instructions (Art. 28), and a **controller** for account, billing, security-log and support data.
- Model providers, hosting and object storage, the identity provider (if third-party), email delivery and payments are **sub-processors**.
- **Open:** the legal entity that operates the service does not exist yet; this is a blocker for any launch.

Regulation text: [GDPR, Regulation (EU) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/oj).

### DPA outline (Art. 28(3))

1. Subject matter, duration, nature and purpose: storing, parsing, categorising and reporting a household's bank statements; for the duration of the subscription plus the deletion window.
2. Data categories and data subjects (see DPIA below).
3. Processing only on documented instructions; the product's features are the instructions.
4. Confidentiality of staff; no staff access to household data without a support request from the household, logged.
5. Security measures (Art. 32): the [Security](#security) section of this page, as an annex.
6. Sub-processors: list below, prior notice of changes (**open:** 30 days), right to object.
7. Assistance with data subject requests, DPIAs and breach notification.
8. Deletion or return at the end: export as a snapshot, then deletion within a stated window.
9. Audits: documentation and the pen-test summary on request.
10. International transfers: none for storage and compute; model inference outside the EU only with a transfer mechanism, or never if EU processing is bought.

### Sub-processor list (draft)

| Sub-processor | Purpose | Location | Status |
| --- | --- | --- | --- |
| Hosting provider (e.g. Hetzner) | compute, primary storage | EU (DE/FI) | **open**: choice at #44 |
| Second object storage (e.g. Scaleway or OVHcloud) | off-site backups | EU (FR) | **open** |
| OpenRouter | model routing | EU only on Business/Enterprise; otherwise **not verified** | **open**: DPA not read |
| Upstream model providers (via OpenRouter, ZDR endpoints) | categorisation, parser and rule drafting | per provider | **open**: list follows the allowlist |
| Identity provider (if not self-run) | sign-in | **open** | **open** |
| Email delivery | magic links, notices | EU preferred | **open** |
| Payment processor | billing (controller data, no ledger) | **open** | **open** |

### DPIA outline (Art. 35)

A DPIA is warranted: systematic processing of financial data that reveals spending, income, family structure and possibly health, religion or political affiliation through merchants and donations.

- **Data categories:** account identity (email, name), household membership; bank statement files and transactions (dates, amounts, descriptions, counterparties, IBANs in text); balances; household and person context (employment, pay, goals, budgets); rules and parsers; session and security logs; model call metadata (task, model, tokens, cost); MCP grants and audit (method and tool name only).
- **Special categories (Art. 9) by inference:** transactions can reveal health (pharmacies, clinics), religion or union membership (donations, dues), sexual life. Not collected on purpose; must be treated as possibly present.
- **Data subjects:** the account holders, other household members, and third parties named in bank text (payees, people sending transfers).
- **Risks:** cross-household leak; breach of the host or backups; operator or staff access; model provider retention or training; inference outside the EU; prompt injection via bank text (T9); account takeover; loss of data; inability to delete from backups; function creep (analytics, ads).
- **Mitigations:** one file per household; per-household keys and crypto-shredding; ZDR enforced, redaction on, EU inference where bought; no staff access without a logged request; MFA option, revocable sessions, OAuth audience-bound tokens for MCP; Litestream PITR and restore drills; logging without payloads; no analytics or advertising on ledger data, written into the DPA; the existing injection defences (output validated, suggestions only).
- **Residual risk and sign-off:** **open**, after the pen test.

### Data subject rights

| Right | How |
| --- | --- |
| Access and portability (Art. 15, 20) | **Export = the existing backup.** Settings → Backups → Back up now produces a `VACUUM INTO` snapshot of the whole household database; the config JSON and the categorised CSV export also stay ([backup.md](../backup.md)). The snapshot restores on a self-hosted install with `npm run restore`. Hosted adds: the download decrypts the file for the requester, and the action requires re-authentication. |
| Rectification (Art. 16) | in the UI, as today (bank text stays verbatim by design; corrections go into counterparty, vendor and category) |
| Erasure (Art. 17) | Account deletion: revoke all sessions and MCP grants, delete the household directory, destroy the household data key (crypto-shredding covers remaining replicas), purge Litestream generations and snapshots by prefix, delete control-DB rows except what billing law requires. **Open:** the window (proposed 30 days, matching the backup retention) and the confirmation sent afterwards. Leaving a shared household removes the member, not the household's data. |
| Restriction and objection (Art. 18, 21) | turning off model features per household (the app already works without a key, apart from the three model tasks) |

### Breach process (Art. 33, 34)

1. **Detect:** alerts on auth anomalies, unexpected file access, control-DB changes, backup integrity failures.
2. **Contain:** revoke sessions and grants, rotate keys, isolate the shard.
3. **Assess:** which households, which data, likelihood of risk; record everything in the breach register whether or not it is notifiable.
4. **Notify the supervisory authority within 72 hours** of becoming aware, where the breach is likely to result in a risk (Art. 33); as processor, notify affected controllers (households) without undue delay (Art. 33(2)).
5. **Inform affected people** when the risk is high (Art. 34). For financial data this is the expected case.
6. **Review:** post-incident write-up, threat model update.

**Open:** lead supervisory authority, which depends on where the operating entity is established.

## Security

- **Isolation:** one file per household; the household path comes only from the server-side session; workers run as non-root on a read-only root filesystem, as the current image does (threat model T13). **Open:** process-per-tenant or sandboxing (gVisor, Firecracker) versus a shared worker pool.
- **Secrets:** per-household data keys wrapped by a KMS key; OpenRouter keys in the secrets store, never in household files (self-hosted keeps the key in `settings`; hosted must not); no secrets in environment dumps or logs.
- **Logging without payloads:** request logs carry route, status, latency, household id and an error id, never request or response bodies, bank text, amounts, model prompts or answers. The self-hosted rules already point this way: generic 500s with an error id (T8), MCP audit without arguments (T4). A test asserts that log lines never contain fixture bank text.
- **Operator access:** break-glass only, two-person, logged, tied to a support request.
- **Web hardening:** everything in the threat model carries over (CSRF checks, nonce CSP, framing denied, upload caps, regex guard, CSV formula neutralising); login throttling becomes per account and per IP instead of process-wide.
- **Supply chain:** the existing pinned actions, signed images, SBOM and `npm audit` gate; deploys only from signed release images.
- **Pen test before launch:** an external penetration test covering tenancy isolation, auth and OAuth for MCP, upload handling and prompt injection, with findings fixed before any household's real data is accepted. The existing review brief (`docs/review/brief.md`) is the starting scope. **Open:** budget and vendor.

## Costs per household

A rough model, to be replaced by measurement. All assumptions are ours, not provider figures, except where linked.

Assumptions:

- An active household's database is 20 MB (**assumption**; to be measured on the beta). With 30 days of PITR history and snapshots, about 3× that in object storage: 60 MB.
- One small VM serves 500 households (**assumption**; SQLite reads are local, the expensive parts are imports and model calls). Two VMs for redundancy per 1,000 households.
- Model use: a few categorisation batches and the occasional parser or rule draft per month. **Assumption: €0.20 to €1.00 per household per month**, highly model-dependent; the spend cap bounds it.

| Item | Monthly, per 1,000 households | Per household |
| --- | --- | --- |
| Compute: 2 × Hetzner VM from €5.49 ([cloud](https://www.hetzner.com/cloud)), sized up to an estimated €40 for headroom (**assumption**) | ~€40 | ~€0.04 |
| Object storage: 60 GB fits in Hetzner's €6.49 base with 1 TB included ([object storage](https://www.hetzner.com/storage/object-storage/)); a second provider for off-site copies at roughly €1 for 60 GB (**not verified** prices) | ~€8 | ~€0.01 |
| Secrets/KMS, monitoring, email | **open**, assume ~€50 | ~€0.05 |
| Model inference (pass-through, capped) | €200 to €1,000 | €0.20 to €1.00 |
| Fixed costs not per household: pen test, legal (DPA, DPIA review), entity, insurance | **open**, not amortised here | |

Conclusion for the gate: infrastructure is cents per household; **model inference and fixed compliance costs dominate**. Pricing should either include a capped model allowance or offer BYOK on a cheaper tier.

## Open questions

1. Operating legal entity, its country and therefore the lead supervisory authority.
2. Hosting choice and the second backup provider; read and attach their DPAs and sub-processor lists.
3. KMS on a budget provider, or self-run secrets service and its operational burden.
4. Encrypted SQLite build compatible with `better-sqlite3` and with Litestream; otherwise encrypt replicas separately.
5. Litestream behaviour with thousands of databases in one process; memory, file handles, upload request volume.
6. OpenRouter: Business plan for EU processing, its DPA and its own logging and retention.
7. Identity: self-run OIDC (EU) versus a third-party provider; whether passwords are offered at all.
8. Refactor of `getDb()` to per-request households without changing the self-hosted path.
9. Limits: database size, rate limits, handle cache size, PITR window, deletion window; all proposed values above need measurement.
10. Bank sync through a licensed aggregator: scope, contract, DPIA update. Not before the CSV-only service has users.
11. Pricing: plan structure, model allowance, BYOK tier.
12. Pen test vendor and budget; incident response on-call for a solo maintainer.

Main risks: compliance cost and operator liability for a one-person project; model inference cost and residency; key management done wrong; drift between hosted and self-hosted code.

## Decision gate

This document feeds the go/no-go review in [sp1thas/pennyloom#44](https://github.com/sp1thas/pennyloom/issues/44), together with waitlist size, beta usage and survey results. If the decision is go, each open question above becomes an issue for the next phase; if no-go or defer, this page stays as the record of what was considered.
