# Security review brief: authentication and upload paths

This is the brief for the independent security review of Pennyloom (sp1thas/pennyloom#39). It tells a reviewer what to look at, which claims to try to break, how to run the app with synthetic data, and how to report. The internal pre-review that came before it, with its probes and results, is in [internal-pre-review.md](internal-pre-review.md).

Pennyloom is a local-first, single-user Next.js app. It reads bank statements (CSV or XLSX), keeps a ledger in SQLite under `$TXN_HOME`, sends parts of it to a language model the owner picks, and exports one categorised CSV. The threat model is [docs/threat-model.md](../threat-model.md); the reporting policy is [SECURITY.md](../../SECURITY.md).

## In scope

Commit: the latest `main` (or the commit named in your invitation). Release: 0.9.0-beta.1 and later.

### 1. Authentication and sessions

| Area | Where | What it does |
| --- | --- | --- |
| Edge guard | `src/proxy.ts` (`proxy`, `guard`, `forward`) | Runs before every route. Same-origin check on unsafe methods, then setup redirect, public pages, session check. Exempts exactly `/api/mcp` (own token) and `GET`/`HEAD /api/health`. Strips a client-set `x-pennyloom-bare` header. |
| Password hashing | `src/lib/auth/password.ts` (`hashPassword`, `verifyPassword`, `validatePassword`) | scrypt N=2^15, r=8, p=1, 16-byte salt, 32-byte key, `timingSafeEqual`. Length 12 to 256; longer input is cut at 256 before hashing. |
| Password and secret storage | `src/lib/auth/store.ts` (`setPassword`, `sessionSecret`, `seedPasswordFromEnv`) | Hash and a random 32-byte session secret in the `settings` table. Setting a password rotates the secret (signs everyone out). `PENNYLOOM_PASSWORD` seeds the password only while none exists. |
| Session tokens | `src/lib/auth/session.ts` (`createSessionToken`, `readSessionToken`) | `v2.<base64url {sid,iat,exp}>.<HMAC-SHA256>`, 7 days. `sid` is 32 random bytes. `v1` tokens are refused. |
| Server-side sessions | `src/lib/auth/sessions.ts`, `src/app/api/auth/sessions/route.ts`, `src/app/api/auth/password/route.ts` | `sessions` table keyed by SHA-256(sid); the proxy accepts a token only while its row exists (one primary-key lookup). Sign-out deletes the row, `DELETE /api/auth/sessions` deletes all, a password change deletes all and starts a fresh one for the caller (sp1thas/pennyloom#116). |
| Session cookie | `src/lib/auth/cookies.ts` (`startSession`, `endSession`) | `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` when the request is HTTPS or `X-Forwarded-Proto: https`. |
| Login | `src/app/api/auth/login/route.ts` | Throttled; the attempt is charged before the hash runs. |
| Rate limiting | `src/lib/auth/throttle.ts` (`retryAfterSeconds`, `recordFailure`, `recordSuccess`) | One process-wide counter: 5 free attempts, then exponential delay up to 15 minutes. Deliberately not per IP (headers can be spoofed). |
| First-run setup code | `src/app/api/auth/setup/route.ts`, `src/lib/auth/setup-code.ts` | First password only with the one-time code printed to the server log at start (140 bits, SHA-256 kept in memory, constant-time compare, charged to the login throttle, forgotten after setup). Not printed when `PENNYLOOM_PASSWORD` seeds the password. The `Host` header is not consulted (sp1thas/pennyloom#115). |
| Sign-in redirect | `src/app/login/page.tsx`, `src/lib/auth/redirect.ts` (`safeNextPath`) | `?next=` limited to a path on this app. |
| CSRF / origin | `src/lib/auth/origin.ts` (`isSameOrigin`) | Unsafe methods need `Origin` (or, when `Origin` is absent or `null`, `Referer`) whose host equals `Host`. Neither header: refused. |
| Security headers | `next.config.ts` (`SECURITY_HEADERS`), `src/lib/csp.ts`, `src/proxy.ts` | `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin` on every path. Per-request nonce CSP from the proxy: `script-src 'self' 'nonce-…' 'strict-dynamic'`, `style-src 'self' 'nonce-…'`, `style-src-attr 'unsafe-inline'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'` (sp1thas/pennyloom#117). |
| Error responses | `src/lib/server/http.ts` (`fail`, `readJson`) | Unknown errors become a generic 500 with an error id; details only in the server log. |

### 2. MCP token authentication at `/api/mcp`

| Area | Where |
| --- | --- |
| Endpoint | `src/app/api/mcp/route.ts` (`POST`): bearer token, per-token rate limit, unauthenticated-call limit, body cap of 1 MB, audit entry per call (method and tool name only) |
| Tokens | `src/lib/mcp/tokens.ts` (`createToken`, `authenticateToken`, `revokeToken`, `rateLimit`, `recordAudit`, `migrateLegacyToken`): 256-bit random, stored as SHA-256, scope `read` only, max 25 active |
| Token management | `src/app/api/mcp/tokens/route.ts`, `src/app/api/mcp/tokens/[id]/route.ts` (behind the session) |
| Tools, resources, prompts | `src/lib/mcp/server.ts` (`buildMcpServer`): must be read-only. A tool that writes the ledger, approves a rule or confirms a transfer is a finding by definition. |

### 3. Upload and import paths

| Area | Where | Controls |
| --- | --- | --- |
| Body cap | `src/lib/ingest/limits.ts` (`bufferBodyWithCap`) | 6 MB per statement, counted while streaming; Content-Length checked first. Also used for parser files (64 KB), config restore (20 MB) and MCP (1 MB). |
| Statement upload | `src/app/api/statements/route.ts`, `src/lib/server/imports.ts` (`convertUpload`, `storeStatement`) | Multipart; account must exist; encoding allow-list; sheet name ≤ 200 chars. The file name is stored as text only; nothing is written to disk. |
| CSV/XLSX parsing | `src/lib/ingest/file-to-csv.ts` (`fileToCsv`, `looksLikeSpreadsheet`, `decodeText`, `cellText`) | `.xls` and `.xlsm` refused; workbook flattened to CSV; formulas contribute only their cached value. |
| Zip bombs and huge sheets | `src/lib/ingest/limits.ts` (`inspectXlsxArchive`, `XLSX_LIMITS`) | Before exceljs sees the file: ≤ 300 entries, no Zip64, no `vbaProject.bin`, every entry really inflated under a 50 MB total budget, ≤ 50,000 rows per sheet and ≤ 1,000,000 cells counted from the raw sheet XML. Then ≤ 20 sheets. |
| Parser specs (LLM-authored, untrusted) | `src/lib/parser/spec.ts` (`parserSpecSchema`), `src/lib/parser/apply.ts` (`applyParserSpec`, `readMatrix`), `src/lib/ai/tasks.ts` | Zod-validated; unknown keys dropped; applied deterministically, never by the model row by row. |
| Shared parser files | `src/lib/parser/share.ts` (`readParserFile`, `buildParserFile`, `redactPrompt`), `src/app/api/parsers/import/route.ts`, `src/lib/server/parser-share.ts` | 64 KB, JSON only, depth ≤ 12, any `*pattern*`/`*regex*` string through the regex guard, imported as a draft. |
| Rule regexes | `src/lib/rules/regex-guard.ts` (`checkRegex`, `safeRegexTest`), `src/lib/rules/engine.ts` | Length cap, structural ReDoS check, input cap. |
| Import | `src/app/api/import/route.ts`, `src/lib/server/imports.ts` (`importStatement`), `src/lib/dedup.ts` | Spec re-validated on every call. |
| Export (formula injection) | `src/lib/csv-safe.ts` (`neutraliseCell`, `neutraliseRecord`), `src/lib/server/export.ts` (`buildExport`), `src/app/api/export/route.ts` | Text cells starting with `=` `+` `-` `@` tab CR LF get a leading `'`; `amount`, `confidence`, `statement_row` are numbers. |
| Backup and restore | `src/db/backup.ts` (`createSnapshot`, `listSnapshots`, `inspectBackup`, `restoreSnapshot`), `scripts/backup.ts`, `src/app/api/backup/route.ts` | Snapshots via `VACUUM INTO`, mode 0600, fixed name pattern. Restore is CLI only, with the app stopped; the file must pass `quick_check`, have Pennyloom tables, a supported `user_version`, and no triggers or views. |
| Config backup (JSON) | `src/lib/server/backup-config.ts` (`exportConfig`, `restoreConfig`), `src/app/api/backup/config/route.ts` | Merge-only; table and column names come from the database, never the file; specs and matchers re-validated. |

## Security claims to test

From [SECURITY.md](../../SECURITY.md) and [docs/threat-model.md](../threat-model.md). Breaking any of these is a finding.

1. **Nothing but `/api/mcp`, `GET /api/health`, `/login`, `/setup` and `/api/auth/*` is reachable without a valid session** (T2). Includes path tricks, method tricks, header tricks.
2. **A stranger cannot claim a fresh install** (T2). Known to be breakable by sending `Host: localhost` (sp1thas/pennyloom#115); further bypasses, or proxies that make it worse, are welcome.
3. **A website you visit cannot change state in the app** through your browser: CSRF, DNS rebinding, clickjacking (T3).
4. **Password guessing is throttled** and the hash is scrypt with a per-password salt (T2).
5. **Signing out, "sign out everywhere" and changing the password revoke tokens on the server.** A token copied before any of them is refused afterwards (sp1thas/pennyloom#116).
6. **An MCP token can only read**; revoked tokens fail at once; tokens are stored hashed; the audit log never holds arguments; calls are rate limited (T4).
7. **A hostile CSV/XLSX cannot exhaust memory or CPU** beyond the stated limits, run macros, fetch anything, or read local files (T7, T10).
8. **Bank text cannot run as a formula when the export is opened** in Excel, LibreOffice or Google Sheets (T5).
9. **A pathological rule or parser regex cannot hang the server** (T6).
10. **Error responses leak no paths, SQL or stack traces** (T8).
11. **Model output stays a suggestion**: it cannot change settings, approve rules or step outside the category list (T9).
12. **The health endpoint reveals nothing beyond `{ ok }`.**
13. **The LLM API key never reaches the browser** (Settings answers `"configured"`) and is never sent to an endpoint other than the one it was entered for.

## Out of scope

- Vulnerabilities in dependencies with no demonstrated impact on Pennyloom (report upstream). Known accepted advisories are listed in SECURITY.md.
- Attacks that need code execution on the owner's machine, another local user, or a compromised browser (residual risks in the threat model), and plaintext data at rest.
- Running exposed over plain HTTP against the documentation's advice, unless a control the docs rely on fails.
- Denial of service by the signed-in owner against their own instance, and volumetric network DoS.
- Social engineering, physical access, the GitHub organisation and CI infrastructure (unless you find a way to tamper with a release; then do report it).
- Model quality issues that do not cross a trust boundary (a wrong category is not a finding; a category outside the list, or a rule approved without the owner, is).
- The docs and landing site.

## Code map

```
src/proxy.ts                     edge guard (auth, CSRF, public routes)
src/lib/auth/                    password, session, sessions, cookies, throttle, origin, redirect, store
src/lib/exposure.ts              loopback Host check (exposure banner)
src/lib/auth/setup-code.ts       one-time first-run setup code
src/app/api/auth/                login, logout, setup
src/app/api/mcp/                 MCP endpoint and token management
src/lib/mcp/                     MCP server (read-only tools) and tokens
src/app/api/statements/          statement upload
src/lib/ingest/                  body cap, zip/xlsx inspection, CSV/XLSX → CSV
src/lib/parser/                  spec schema, applier, parser files
src/lib/rules/regex-guard.ts     ReDoS guard
src/lib/csv-safe.ts              export formula neutralisation
src/lib/server/export.ts         export
src/db/backup.ts                 snapshots and restore; scripts/backup.ts is the CLI
src/lib/server/backup-config.ts  config JSON export/restore
src/lib/server/http.ts           error handling
next.config.ts                   security headers
src/lib/__tests__/               tests; security-review-*.test.ts are the pre-review probes
```

## Running it

Requirements: Node 24 (22 works), npm, git. No real bank data is needed or wanted; use the bundled synthetic statements.

```bash
git clone https://github.com/sp1thas/pennyloom && cd pennyloom
npm ci
npm test                         # all tests
npm run test:coverage            # with the CI coverage gate
npx vitest run src/lib/__tests__/security-review-auth.test.ts   # one probe file
npm run typecheck
```

A local instance with demo data, in a throwaway data directory:

```bash
export TXN_HOME="$(mktemp -d)"
npm run dev                      # http://localhost:3000, bound to 127.0.0.1
# open /setup, enter the setup code from the server output and a 12+ character password,
# then click "Load demo data" on the Overview
```

or headless, with the password from the environment and the demo loaded over the API:

```bash
export TXN_HOME="$(mktemp -d)" PENNYLOOM_PASSWORD='review-password-123'
npm run build && npm start &
curl -s -c jar -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' \
  -d '{"password":"review-password-123"}' http://localhost:3000/api/auth/login
curl -s -b jar -X POST -H 'Origin: http://localhost:3000' http://localhost:3000/api/demo
```

The Docker image (`docker compose up -d --build`) runs the same app as a non-root user on a read-only root filesystem, published on `127.0.0.1:3000`. To test network exposure, publish it on another interface in a lab network only.

An MCP token: Context → MCP → create token (shown once), then

```bash
curl -s -H "Authorization: Bearer plmcp_…" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' http://localhost:3000/api/mcp
```

Model calls are never needed for this review. If you want to exercise them, point Settings → Model endpoint at a local OpenAI-compatible server (see [docs/llm-endpoints.md](../llm-endpoints.md)); do not use a paid key you care about.

## Attack ideas

Starting points, not a checklist. The pre-review already tried the items marked *(probed)*; see its results before repeating them.

- **Proxy bypass:** encoded or doubled slashes, `..` segments, trailing dots, case, `%2F`, Next.js internal headers (`x-middleware-subrequest`, `x-invoke-*`, `x-nextjs-*`), RSC and server action requests (`Next-Action` header) to pages *(partly probed)*.
- **Setup:** guessing or replaying the setup code, the code after setup or a restart, where the code can leak (logs, error responses), races between two setup requests *(Host probed and dropped from setup; #115)*.
- **Sessions:** token forgery, algorithm confusion, base64url edge cases, replay after logout or "sign out everywhere" (#116, fixed), the password change route, cookie tossing from a sibling `*.localhost` origin, `Secure` flag behind a TLS proxy.
- **Throttle:** parallel guesses *(probed, fixed)*, many sessions, resetting it via restart or `recordSuccess`, lockout of the owner (documented trade-off).
- **CSRF and the browser:** `Origin: null` with a forged `Referer`, form posts with `text/plain`, DNS rebinding against a fresh install, framing, `window.opener`, open redirects after sign-in *(probed, fixed)*.
- **MCP:** token scope widening, timing on hash lookup, tools whose arguments reach SQL or regexes, resource URIs, prompt arguments, batch JSON-RPC requests, oversized or chunked bodies *(partly probed)*, audit log flooding *(probed, fixed)*.
- **XLSX:** zip bombs, overlapping or lying zip entries, local header vs central directory mismatch, data descriptors, Zip64, huge shared strings, styles or drawings, deeply nested XML, DOCTYPE/XXE/billion laughs, external links, OLE objects, sheet names with control characters, dates that overflow *(several probed)*.
- **CSV:** encodings (UTF-16, overlong UTF-8, Windows-1253), BOMs, delimiter sniffing tricks, huge single cells, millions of short rows inside 6 MB, quote balancing.
- **Parser specs:** a model or parser file that produces a spec which reads the wrong columns silently, `descriptionTemplate` placeholders, prototype keys *(probed)*, pattern fields that slip past the regex guard.
- **Export:** formula starters the neutraliser misses (full-width `＝`, leading spaces, DDE in LibreOffice, `0x` prefixes, values that become formulas after Excel's type guessing), CSV row/column breaking.
- **Backup and restore:** crafted SQLite files (triggers and views are refused; what about `sqlite_stat1`, page-level corruption that passes `quick_check`, virtual tables), the config JSON (approved rules, rows that collide with seeded ones), snapshot name handling.
- **Data leaks:** paths or SQL in errors, the API key in any response, ledger data in logs.

## How to report

- **Vulnerabilities** (anything that breaks a claim above, or a plausible attack on a real install): report **privately** through GitHub, Security tab → *Report a vulnerability* on sp1thas/pennyloom. This opens a private advisory only you and the maintainer see. Acknowledgement within 5 working days, assessment within 14, coordinated disclosure within 90 days, credit in the advisory unless you prefer not.
- **Hardening suggestions and low-risk observations** with no realistic exploit (missing defence in depth, documentation gaps): a public issue with the `security` label is fine. If in doubt, report privately; we can make it public later.
- Never include real bank data, a real statement or a real API key. Use the synthetic fixtures or invent values.
- When the review is complete, a short summary of what you covered (even with no findings) helps: it goes into the published review summary on sp1thas/pennyloom#39, with your name or anonymously as you prefer.

### Findings template

```markdown
### Title
One line: what an attacker can do.

- Severity (your estimate): critical / high / medium / low / informational
- Affected: commit or version, file and function
- Preconditions: default install? exposed? signed in? attacker-controlled file?
- Claim broken: number from the brief, or "new"

### Steps to reproduce
Exact requests or a test (a vitest file in src/lib/__tests__ is ideal), with synthetic data.

### Impact
What is read, changed or exhausted, and by whom.

### Suggested fix (optional)

### Notes
Anything you tried that held up, so it can go into the summary.
```

Severity guide: **high** = data read or changed, or the instance taken over, by someone without the password on a default or documented setup; **medium** = the same under a plausible non-default setup, or a reliable crash from an uploaded file; **low** = needs unlikely conditions or yields little; **informational** = defence in depth.

## Invitation text

For the maintainer to send (email or GitHub message). Fill in the brackets.

> Subject: Invitation: independent security review of Pennyloom (auth and upload paths)
>
> Hi [name],
>
> I maintain Pennyloom, an open-source (AGPL-3.0), local-first app that turns bank statement CSV/XLSX files into a categorised ledger, with an optional language model for categorisation. Before the public beta in [month], I am asking a few people whose work I respect to review the two riskiest parts: authentication (sign-in, sessions, CSRF, the MCP token endpoint) and the upload paths (CSV/XLSX parsing, limits, parser specs, export, backup restore).
>
> The brief is here: https://github.com/sp1thas/pennyloom/blob/main/docs/review/brief.md. It lists the scope with file and function names, the security claims to try to break, how to run it locally with synthetic demo data in a few minutes, attack ideas, and what I already tested myself.
>
> What I am asking for: [a few hours / whatever time you can give] between [start date] and [end date]. Vulnerabilities go through a private GitHub security advisory; smaller observations can be public issues. Nothing needs real financial data.
>
> What you get: credit in the advisories and in the published review summary (or anonymity, if you prefer), and my thanks. [Optional: an honorarium of …]
>
> If you can do it, reply with a yes and the dates that suit you; if not, no problem at all, and a pointer to someone else would be very welcome.
>
> Thanks,
> [maintainer name]
