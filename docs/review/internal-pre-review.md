# Internal pre-review: authentication and upload paths

Before inviting outside reviewers (sp1thas/pennyloom#39, brief in [brief.md](brief.md)), the maintainers probed the same scope with tests on synthetic data. This page lists every probe, what happened, the severity, and whether it was fixed in the same change or filed. It is not a substitute for the independent review: it is the baseline the reviewers start from.

- Date: December 2026, on `main` after 0.9.0-beta.1.
- Method: vitest probes against the real route handlers, the edge proxy and the libraries, with throwaway `TXN_HOME` directories. No network, no real data.
- Probe files: `src/lib/__tests__/security-review-auth.test.ts` (P1 to P6), `security-review-mcp.test.ts` (P7), `security-review-upload.test.ts` (P8 to P12), with hand-built workbooks from `security-xlsx-fixtures.ts`. Tests named `KNOWN (#n)` pin a weakness that is filed and not yet fixed, so the fix has to flip them.
- Severity: **high** = data read or changed, or the instance taken over, by someone without the password on a default or documented setup; **medium** = the same under a plausible non-default setup, or a reliable crash from an uploaded file; **low** = unlikely conditions or little gain; **info** = defence in depth or no issue.

## Summary

| # | Finding | Severity | Status |
| --- | --- | --- | --- |
| F1 | Login throttle bypassed by sending guesses in parallel; unbounded parallel scrypt could also exhaust memory | Medium | Fixed |
| F2 | First-run setup can be claimed by any client that sends `Host: localhost` | Medium | Fixed after the review: one-time setup code (sp1thas/pennyloom#115) |
| F3 | First-run setup allowed a request with no `Host` header at all | Low | Fixed |
| F4 | Oversized sheets were refused only after exceljs had loaded the whole workbook (~0.9 GB peak for a 5 MB file) | Low | Fixed |
| F5 | Open redirect after sign-in via `?next=/\evil.example` | Low | Fixed |
| F6 | Unauthenticated MCP calls were unlimited and each wrote an audit row, so a flood could push real entries out of the log | Low | Fixed |
| F7 | MCP endpoint read a chunked body whole before checking its size | Low | Fixed |
| F8 | Restore accepted a backup containing triggers or views, which would then run inside the app | Low | Fixed |
| F9 | Signing out does not revoke a copied session token (stateless, valid 7 days) | Low | Fixed after the review: server-side sessions (sp1thas/pennyloom#116) |
| F10 | No framing protection headers | Low | Fixed (framing, `nosniff`, referrer); nonce-based script and style CSP fixed after the review (sp1thas/pennyloom#117) |
| F11 | A JSON body of `null` crashed handlers with a 500 | Info | Fixed |
| F12 | Malformed workbook XML (DOCTYPE entities) answered 500 instead of 422 | Info | Fixed |

No high-severity finding. Everything else probed held; details below.

## Probes and results

### P1 Auth bypass at the edge proxy

- **Probe:** every API route without a session (existing suite); path variants that might match a public route or slip past it: `/api/mcp/`, `/api/MCP`, `/api/health/`, `/api/health/../rules`, `/api/auth/login/../../rules`, `%2F`-encoded segments, `/login/../api/rules`; an MCP bearer token sent to a normal route; client-set `x-pennyloom-bare`, `x-forwarded-*` and `x-middleware-subrequest` headers.
- **Result:** held. The proxy compares exact pathnames after URL normalisation, so variants fall through to the session check (401 or redirect). The bearer token is ignored outside `/api/mcp`. The bare-layout marker is always overwritten.
- **Severity:** none.

### P2 Session fixation and session lifetime

- **Probe:** plant a forged cookie, then sign in; replay a token issued before a password change; replay a token after sign-out.
- **Result:** fixation held: the server never adopts a client value, it always mints a new token and refuses the planted one. A password change rotates the secret and refuses older tokens. **F9:** sign-out only expires the browser cookie; a token copied earlier still works until its 7-day expiry, and there is no way to end other sessions short of changing the password.
- **Severity:** F9 low (needs a stolen `HttpOnly`, `SameSite=Strict` cookie). Filed as sp1thas/pennyloom#116 (session ids, server-side revocation, "sign out everywhere"), since fixed: tokens carry a random `sid` whose hash must exist in the `sessions` table, and the probe now asserts that a copied token is refused after sign-out.

### P3 Brute-force limits

- **Probe:** 20 wrong passwords sent at once; a 1 MB password; malformed bodies.
- **Result:** **F1:** all 20 parallel guesses reached the password check. The route checked the throttle, then awaited body parsing and the ~100 ms scrypt hash, and only recorded the failure afterwards, so any number of concurrent guesses passed the check. Each concurrent scrypt also takes 32 MB, so a large burst could exhaust memory. Long passwords are cut at 256 characters before hashing (held).
- **Fix:** the login route now checks the throttle and charges the attempt in the same synchronous step, right before hashing, and clears it on success (`src/app/api/auth/login/route.ts`). Now at most 5 of the 20 reach the hash and the rest get 429.
- **Severity:** F1 medium (sign-in is the only barrier on an exposed install). The process-wide counter means a guesser can lock the owner out for up to 15 minutes; that trade-off is documented in the threat model and unchanged.

### P4 Host-header tricks around the loopback setup rule

- **Probe:** `isLoopbackHost` against look-alikes (`localhost.evil.example`, `127.0.0.1.nip.io`, `0.0.0.0`, IPv4-mapped IPv6, trailing dot, extra colons); setup with a DNS-rebinding style `Host`; setup without a `Host` header; setup with a spoofed `Host: localhost:3000` and a foreign `X-Forwarded-For`.
- **Result:** look-alikes and rebinding hosts are refused. **F3:** a request with no `Host` header (possible over HTTP/1.0) counted as loopback. **F2:** a spoofed `Host: localhost` is accepted from anywhere: the route only sees the header, and Next.js fills in `X-Forwarded-For` only when the client did not send one, so there is nothing trustworthy to check. A reverse proxy that forwards `Host: 127.0.0.1` (nginx's default) does the same for every visitor.
- **Fix:** F3 fixed: setup now requires a `Host` header (`src/app/api/auth/setup/route.ts`). F2 needed a design change and was filed as sp1thas/pennyloom#115, since fixed: setup requires a one-time code printed to the server log (`src/lib/auth/setup-code.ts`), and the `Host` check was dropped from setup because the code makes it redundant. The probe in `security-review-auth.test.ts` now asserts the refusal.
- **Severity:** F2 medium (non-default exposure, fresh install without `PENNYLOOM_PASSWORD`, attacker first). F3 low.

### P5 CSRF on state-changing routes, and framing

- **Probe:** `POST`/`PUT`/`PATCH`/`DELETE` (and lower-case `post`) with look-alike origins: other port, `localhost:3000.evil.example`, `localhost:3000@evil.example`, the host in a query string, `null`; foreign `Origin` with a same-origin `Referer`; cross-origin sign-in, sign-out and setup; `OPTIONS` without a session; cookie attributes; response headers.
- **Result:** all cross-origin variants refused with 403; the `Referer` fallback is used only when `Origin` is missing or `null`; `OPTIONS` still needs a session; the cookie is `HttpOnly`, `SameSite=Strict`, `Path=/`. **F10:** no header refused framing. `SameSite=Strict` already keeps a framed copy signed out, so this was defence in depth.
- **Fix:** `next.config.ts` now sends `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin` on every path. A nonce-based script and style policy was filed as sp1thas/pennyloom#117, since fixed: the proxy sends the whole policy with a per-request nonce, and `next.config.ts` keeps the other three headers.
- **Severity:** F10 low.

### P6 Open redirect after sign-in

- **Probe:** `/login?next=` with `//evil.example`, `/\evil.example`, `/\t/evil.example`, `/\n/evil.example`, absolute and `javascript:` URLs.
- **Result:** **F5:** the page accepted any value starting with `/` but not `//`, so `/\evil.example` passed. Browsers read `\` as `/`, and the client router then left the app after a successful sign-in, a ready-made phishing link.
- **Fix:** `safeNextPath` (`src/lib/auth/redirect.ts`) refuses backslashes and control characters and resolves the value against a fixed origin, keeping it only if the origin is unchanged. Used by `src/app/login/page.tsx`.
- **Severity:** low.

### P7 MCP token scope and abuse

- **Probe:** bearer scheme case and spacing, `Basic` and bare tokens; a token whose stored scope was changed to `write`; a session cookie instead of a token; the tool list and calls to invented write tools (`approve_rule`, `create_token`, `update_settings`, `../tokens`); token and argument text in the database; 40 calls with wrong tokens; audit retention under a flood; a 20 MB chunked body without `Content-Length`; a declared oversized body; `GET` and `DELETE`.
- **Result:** scope held: only `read` tokens work, the session cookie is ignored, every listed tool is a read, unknown tools fail and nothing in the database changes, the token is stored only as a hash and arguments never reach the audit log. **F6:** calls without a valid token had no limit and each one wrote an audit row; retention pruned by age across all rows, so a flood of failed calls could push out the record of a leaked token's use. **F7:** the body was read whole (`request.text()`) before its length was checked when no `Content-Length` was sent. The 256-bit tokens themselves cannot be guessed.
- **Fix:** failed calls share a limit of 30 per minute (`UNAUTHENTICATED_PER_MINUTE`); past it they get 429 and no audit row, while clients with a valid token are unaffected. Retention now prunes failed-call rows (keep 500) and token rows (keep 5,000) separately, with a stable tie-break. The body goes through `bufferBodyWithCap`, which stops reading past 1 MB (`src/app/api/mcp/route.ts`, `src/lib/mcp/tokens.ts`).
- **Severity:** F6 low, F7 low (needs a valid token).

### P8 Malicious XLSX

- **Probe:** a sheet of 60,000 rows (about 5 MB zipped, well under the upload cap); 101 rows against a 100-row limit; cells summed across sheets; namespace-prefixed `<x:row>`; a workbook with an external link part and formula cells (`HYPERLINK`, `[1]Sheet1!A1`) with `fetch` spied on; a DOCTYPE with a `SYSTEM` entity pointing at a local file (XXE); nested internal entities (billion laughs). Zip bombs, lying sizes, many entries, macros and too many sheets were already covered by `upload-limits.test.ts`.
- **Result:** **F4:** the row and cell limits were enforced only after `exceljs` had loaded every sheet. Measured: a 1,000,000-row sheet in a 5 MB file peaked at about 0.9 GB extra memory and 3 s of CPU before being refused (the largest *accepted* sheet, 50,000 × 20, peaks around 450 MB). External links and formulas contribute only their cached values and nothing is fetched. XXE and entity expansion are refused by the XML parser (undefined entity), but **F12:** that surfaced as a 500.
- **Fix:** `inspectXlsxArchive` already inflates every part under the 50 MB budget; it now also counts `<row>` and `<c>` elements in each worksheet part and refuses more than 50,000 rows in a sheet or 1,000,000 cells in the workbook before `exceljs` runs. A 60,000-row sheet is now refused in well under a second. Load errors from `exceljs` become a 422 "could not be read".
- **Severity:** F4 low (needs the owner to upload a hostile file, and the cost is bounded by the zip budget), F12 info.

### P9 CSV injection in exports

- **Probe:** statement rows whose descriptions start with `=HYPERLINK(…)`, `+SUM`, `@cmd`, `-2+3`, tab, CR and a DDE payload, an account whose bank and person names start with `=` and `+`, and an uploaded file named `=cmd.csv`; uploaded, imported and exported through the real routes, then every exported cell checked.
- **Result:** held. Every text column, including `statement_file`, `org` and `person`, gets the leading `'`; `amount`, `confidence` and `statement_row` stay numbers. The download name is fixed by the server. Not neutralised by design: a cell starting with a space or a full-width `＝`, which Excel, LibreOffice and Google Sheets import as text; reviewers are welcome to prove otherwise.
- **Severity:** none.

### P10 Oversized uploads

- **Probe:** an 8 MB statement upload and a 21 MB config restore streamed without `Content-Length`; a 300 KB parser file; a parser file nested 2,000 levels deep.
- **Result:** held. Each stops reading at its cap (6 MB, 20 MB, 64 KB) with 413; the nested file is refused before it is walked.
- **Severity:** none.

### P11 Path handling in uploads and restore

- **Probe:** a statement uploaded as `../../../../pennyloom-escape.csv`; stray files in `backups/` (`evil.sqlite`, a `.partial`); a crafted backup with an `AFTER INSERT` trigger that zeroes amounts, and one with a view over `settings`.
- **Result:** no HTTP route takes a file path: uploads are stored in the database and the name is only text, so nothing is written outside (or inside) `TXN_HOME`. Restore is CLI only, with a path the owner types. Snapshot listing ignores files that do not match the snapshot name pattern. **F8:** `inspectBackup` accepted a backup containing a trigger or view. Pennyloom never creates either, so one would come from a tampered or foreign file and would run inside the app on later writes.
- **Fix:** `inspectBackup` (`src/db/backup.ts`) now refuses any backup with a trigger or view and names them.
- **Severity:** low (the owner has to restore a file from someone else).

### P12 Prototype pollution through parser spec JSON and config backups

- **Probe:** `__proto__` and `constructor.prototype` keys at the top of a spec, inside `columns` and in a shared parser file; `descriptionTemplate` placeholders `{__proto__}`, `{constructor}`, `{toString}`; a config backup row with a `__proto__` key and a column name carrying SQL.
- **Result:** held. Zod builds fresh objects with only known keys; `Object.prototype` is untouched. Template placeholders are looked up in a `Map` of header names, so prototype names resolve to nothing. Config restore takes table and column names from the database schema and checks keys with `Object.hasOwn`, so the SQL-looking key is ignored.
- **Severity:** none.

### Also checked

- **Error responses (T8):** a malformed login body answers JSON with no stack or path. **F11:** a body of literally `null` crashed the field read in every JSON route with a (generic) 500; `readJson` now refuses it with 422.
- **Config restore trust:** a config JSON can add rules with status `approved`. It is meant for the owner's own backups (parser files from others go through `readParserFile` and arrive as drafts); noted for the reviewers, no change.
- **`/api/mcp` and browsers:** it skips the origin check by design. A cross-site page cannot send an `Authorization` header without a CORS preflight, and the endpoint sends no CORS headers.

## What changed in this review

- `src/app/api/auth/login/route.ts`: throttle charged before the hash (F1).
- `src/app/api/auth/setup/route.ts`: `Host` required (F3).
- `src/lib/ingest/limits.ts`: row and cell counts from raw sheet XML (F4); `src/lib/ingest/file-to-csv.ts`: unreadable workbooks are a 422 (F12).
- `src/lib/auth/redirect.ts`, `src/app/login/page.tsx`: safe sign-in redirect (F5).
- `src/app/api/mcp/route.ts`, `src/lib/mcp/tokens.ts`: unauthenticated limit, per-class audit retention, streamed body cap (F6, F7).
- `src/db/backup.ts`: triggers and views refused on restore (F8).
- `next.config.ts`: framing, `nosniff` and referrer headers (F10).
- `src/lib/server/http.ts`: `null` JSON body refused (F11).

Filed: sp1thas/pennyloom#115 (setup code), sp1thas/pennyloom#116 (session revocation), sp1thas/pennyloom#117 (script CSP).
