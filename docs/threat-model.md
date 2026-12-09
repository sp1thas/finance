# Threat model

Pennyloom reads bank statements, keeps a ledger in SQLite and sends parts of it to a language model you choose. This page says what it protects, from whom, where the trust boundaries are, and which risks remain. It describes the app as of the M1 security baseline; report anything that looks wrong through [SECURITY.md](../SECURITY.md).

## Default posture

One person, one machine, one browser. `npm run dev` and `npm start` bind to `127.0.0.1`, the app asks for a password on first run, and the only data that leaves the machine is what you send to OpenRouter and the model you picked. Everything below assumes that posture; the section [When it is exposed](#when-it-is-exposed) says what changes otherwise.

## Assets

| Asset | Why it matters | Where it lives |
| --- | --- | --- |
| Ledger: transactions, accounts, balances, statement CSVs | Reveals income, spending, habits, family structure | `$TXN_HOME/db.sqlite` (plaintext SQLite) |
| Household context: people, employment, pay, goals | Sensitive personal data | same database |
| App password hash and session secret | Gate to everything else | `settings` table (scrypt hash, random secret) |
| Session records | Which signed-in browsers are still valid | `sessions` table (SHA-256 of each session id, times, a short browser summary) |
| OpenRouter API key | Spendable credit | `settings` table, or `OPENROUTER_API_KEY` |
| MCP tokens | Read access to the ledger from outside the UI | `mcp_tokens` table, stored as SHA-256 hashes |
| Exported CSV | Whole ledger in one file | wherever you save it |

## Actors

| Actor | Capability assumed |
| --- | --- |
| You | Owner. Trusted. |
| Someone on your network | Can send HTTP to the port if the app is exposed beyond loopback |
| A website you visit | Can make your browser send requests to `localhost` (CSRF, DNS rebinding) |
| A hostile statement or bank text | Controls CSV/XLSX contents and transaction descriptions; reaches the model and your spreadsheet |
| The model provider and the model | Sees what you send; its output is untrusted |
| An MCP client you authorise | Read access through a token you issued |
| Another local user or malware on your machine | Out of scope (see residual risks) |

## Trust boundaries and data flows

```
 browser ──(session cookie, same-origin)──▶ Next.js app ──▶ SQLite in $TXN_HOME
                                              │   ▲
   uploaded CSV/XLSX ─(size cap, zip checks)──┘   │
                                              │   └── MCP client ─(bearer token, rate limit, read-only)
                                              ▼
                                         OpenRouter ─▶ model
```

1. **Browser to app.** Password sign-in, signed `HttpOnly`/`SameSite=Strict` cookie, same-origin check on every state-changing request, login throttling.
2. **Upload to parser.** Files are untrusted. The size cap is enforced while the body streams, `.xlsx` archives are inflated under a hard cap before parsing, sheet/row/cell counts are limited and macro files are refused. Imported parser files are untrusted too: capped at 64 KB, JSON only, depth-limited, validated against the spec schema, with any pattern passed through the rule regex guard, and stored as drafts until the owner imports a statement with one.
3. **App to model.** Only the following leave the app, to the configured endpoint (OpenRouter and the model you picked by default, or a server of your choice such as a local Ollama, see [llm-endpoints.md](llm-endpoints.md)). The endpoint URL must be plain `http(s)` without credentials; loopback and LAN hosts are allowed because the owner configures it behind the sign-in, requests never follow redirects, and moving the endpoint to another server clears the stored key:
   - *categorise:* for each transaction in a batch the date, absolute amount, currency, description and counterparty; the list of allowed category paths; up to 25 of your approved rules; optional guidance text;
   - *rules:* the rule sentence you typed or an example set of descriptions, counterparties, vendors and amounts, the category list and your account labels;
   - *parser:* the header and up to 25 sample rows (cells cut at 120 characters) of a statement, the account's bank name, person, type and currency, and your notes.
   Names of household members appear only if they are in those fields. Nothing is sent without you pressing a button that calls the model; that button first shows the exact request body and its estimated cost. Optional redaction replaces IBANs, account numbers and owner-entered names with placeholders before sending and restores them locally (see [ai-data-flow.md](ai-data-flow.md)). The whole app works without a key apart from these three tasks.
4. **Model to app.** Output is untrusted: zod-validated, retried once, and constrained to existing category paths. It lands as `suggested`; a rule is `proposed` until you approve it.
5. **App to MCP clients.** `/api/mcp` is read-only, needs a live named token, is rate limited per token and logged by method and tool name.
6. **App to spreadsheet.** The exported CSV neutralises cells that a spreadsheet would run as a formula.

## Threats and mitigations

| # | Threat | Mitigation | Issue |
| --- | --- | --- | --- |
| T1 | Another device on the network reaches the app | Binds to `127.0.0.1`; warning banner when reached through another host | sp1thas/pennyloom#7 |
| T2 | Anyone who reaches the app reads or edits the ledger | App password (scrypt), session cookie backed by a server-side session (sign-out, "sign out everywhere" and a password change revoke copied tokens), first-run setup only with the one-time code printed to the server log (only its hash is kept in memory; wrong codes count against the login throttle), login throttle charged before the hash runs so parallel guesses count | sp1thas/pennyloom#8, #115, #116 |
| T3 | A website drives the app from your browser (CSRF, framing) | `SameSite=Strict` cookie plus Origin/Referer check on non-safe methods; `frame-ancestors 'none'` and `X-Frame-Options: DENY` on every response; sign-in redirect limited to paths on this app | sp1thas/pennyloom#8, #39 |
| T3b | Bank text or another value reaches the page unescaped and runs as script (XSS) | React escapes all text; nonce-based Content-Security-Policy per request (`script-src 'nonce-…' 'strict-dynamic'`, no inline handlers, `<style>` only with the nonce, `connect-src 'self'`), so an injected script neither runs nor sends the ledger elsewhere | sp1thas/pennyloom#117 |
| T4 | MCP token leaked, shared too widely or never rotated | Hashed storage, shown once, several named tokens, revoke, last-used time, rate limit, audit log, read-only scope; calls without a valid token are limited together and logged apart, so they cannot push token entries out of the audit log | sp1thas/pennyloom#9, #39 |
| T5 | A malicious bank description runs as a formula when you open the export | Text cells starting with `=` `+` `-` `@` tab CR LF get a leading quote | sp1thas/pennyloom#10 |
| T6 | A pathological rule regex hangs the server (ReDoS) | Length cap, structural check for nested/quantified groups and backreferences, input cap | sp1thas/pennyloom#11 |
| T7 | A huge upload or zip bomb exhausts memory; macro workbooks | Streaming size cap, bounded inflation, sheet/row/cell limits (rows and cells counted from the raw sheet XML before the workbook is loaded), `.xlsm` refused, XML entities refused | sp1thas/pennyloom#12, #39 |
| T8 | Error responses leak paths, SQL or stack traces | Generic 500 with an error id; details only in the server log | sp1thas/pennyloom#13 |
| T9 | Instructions hidden in bank text steer the model | Text sent as data, output validated and constrained, results stay suggestions, settings and rules cannot be changed by output; corpus tested in CI | sp1thas/pennyloom#14 |
| T10 | A vulnerable dependency in the upload path (zip slip in `unzipper`) | Override to a patched release; `npm audit` gates CI | sp1thas/pennyloom#71 |
| T11 | Running on an unsupported Node crashes or misbehaves | Node 22 declared in `engines`, `.nvmrc`, README | sp1thas/pennyloom#69 |
| T12 | Supply-chain and CI tampering | Actions pinned by SHA, Dependabot, CodeQL, signed-tag releases, branch protection; release images signed with cosign (keyless) with build provenance, CycloneDX SBOM on each release (RELEASING.md) | sp1thas/pennyloom#3, #5, #6 |
| T13 | A compromised app process in the container writes outside its data or escalates | Non-root user, read-only root filesystem, no capabilities, `no-new-privileges`, base image pinned by digest; images pushed to GHCR only from signed `v*` tags | sp1thas/pennyloom#21 |

## When it is exposed

If you run it for other devices (home server, VPN, container), you are moving from "one person on one machine" to "a network service":

- Put it behind a reverse proxy that terminates HTTPS. The password, the session cookie and the ledger would otherwise cross the network in clear text.
- The session cookie gets the `Secure` flag only when the request is HTTPS; the loopback banner can be hidden by a proxy that rewrites `Host`. Do not rely on it.
- Login throttling is process-wide, not per client, so a determined guesser can lock you out for up to 15 minutes. Use a long password and rate limit at the proxy.
- `/api/mcp` is the one route outside the password that reaches data. Treat its tokens like passwords and keep the rate limit low.
- `GET /api/health` is also outside the password, for container healthchecks. It answers only `{"ok":true}` (or `{"ok":false}` with 503 when the database cannot be opened): no version, path, count or error text.
- The Docker image runs as an unprivileged user (uid 1000) and the compose file adds a read-only root filesystem, `cap_drop: [ALL]`, `no-new-privileges` and a port published on `127.0.0.1` only. Keep those if you change the setup.
- There is no multi-user model: anyone who signs in sees everything.

## Residual risks

Stated plainly, because they are real:

- **Plaintext at rest.** `db.sqlite`, the stored statement CSVs and the OpenRouter key are not encrypted. Anyone or anything that can read `$TXN_HOME` can read the ledger. Use full-disk encryption and file permissions; encryption in the app is not planned for the beta.
- **A compromised machine or browser** defeats everything here.
- **Auto-accept** (off by default): when enabled it only approves a merchant you have already approved under the same category (earlier AI auto-accepts do not count), so injected bank text cannot get a first-seen merchant approved unreviewed (sp1thas/pennyloom#77). A merchant you already trust can still be mis-filed within that category history, and a hostile description that looks like a trusted merchant's token shares its history; review the "AI" source filter occasionally.
- **What the model provider sees.** Descriptions and amounts go to OpenRouter and whichever upstream provider serves your model; their retention and logging policies apply, not ours. Pick a model and provider you are comfortable with, turn on redaction, use a local endpoint, or categorise by hand and rules only.
- **The Content-Security-Policy allows inline style attributes** (`style-src-attr 'unsafe-inline'`), which React and Recharts need. An injected attribute could restyle the page, but cannot run script or load anything from another origin. `next dev` relaxes the policy further (`'unsafe-eval'`, inline styles); never expose a dev server (sp1thas/pennyloom#117).
- **First-run setup proves log access, not presence.** Until a password is set, whoever can read the server log (the terminal, `docker logs`, `journalctl`) can claim the install with the printed setup code (sp1thas/pennyloom#115). The `Host` header is no longer consulted for setup: a client chooses it freely, and the code is the actual secret. Anyone with access to that log already controls the server. Logs shipped to a shared log service carry the code until setup is done; set `PENNYLOOM_PASSWORD` there instead.
- **A stolen session cookie works until you act.** Sessions are revocable (sp1thas/pennyloom#116): signing out, **Sign out everywhere** and a password change end them on the server. A copied cookie still works until one of those happens or it expires (7 days, no idle timeout), so sign out on shared machines.
- **Restoring a backup from someone else** is not a sharing feature: a restored database or config JSON is trusted (config JSON may carry approved rules). Restore refuses triggers and views, which Pennyloom never creates.
- **The regex guard is a heuristic.** It rejects what it recognises as dangerous and caps input, but it is not a proof of linear time.
- **Single process throttling and rate limits** reset when the app restarts.
- **Backups are not encrypted.** Snapshots in `$TXN_HOME/backups/` hold the full ledger in plaintext, and the config JSON holds your context; protect them like the database (see [backup.md](backup.md)). A snapshot is a full copy of the database, so it also holds the OpenRouter key if it was entered in Settings, the sign-in password hash, the session secret and the session records; restoring one brings back the sessions that were live when it was taken (use **Sign out everywhere** afterwards if that matters). The config JSON holds none of those.

## Reviewing this document

Update it when a feature adds a data flow, a route outside the password, or a new thing that is sent to a model. The tests in `src/lib/__tests__` named after the issues above (`prompt-injection`, `mcp-tokens`, `upload-limits`, `regex-guard`, `csv-safe`, `http`, `auth`) and the security review probes (`security-review-*`, see [review/internal-pre-review.md](review/internal-pre-review.md)) are the executable half of this page.
