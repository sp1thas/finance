# Install

Pennyloom runs on your own machine: one process, one SQLite file, no database server and no account anywhere. There are two ways to run it, Docker (recommended) and native Node. Both serve the same app on `http://localhost:3000`. On a Raspberry Pi 5, see [raspberry-pi.md](raspberry-pi.md).

## Docker (recommended)

A multi-arch image (`linux/amd64`, `linux/arm64`) is published to `ghcr.io/sp1thas/pennyloom` for every release tag. The `docker-compose.yml` in the repository pins a release and runs it hardened. You only need that one file:

```bash
curl -fsSLO https://raw.githubusercontent.com/sp1thas/pennyloom/main/docker-compose.yml
docker compose up -d
```

The pinned `0.9.0-beta.1` image is not on GHCR yet, because the release tag that publishes it is still pending. Until then, run `docker compose up -d --build` from a checkout to build the same image locally.

Then open `http://localhost:3000` and choose a password. For a headless start, put `PENNYLOOM_PASSWORD` (at least 12 characters) in a `.env` file next to the compose file before the first start. The same file can hold `OPENROUTER_API_KEY`, or `LLM_BASE_URL` and `LLM_API_KEY` for a local model server ([llm-endpoints.md](llm-endpoints.md)); all of them can also be set later in Settings. From inside the container, a model server on the Docker host is `http://host.docker.internal:<port>/v1`, not `localhost`.

What the compose file sets up:

- **Data** lives on the named volume `pennyloom-data`, mounted at `/data` (`TXN_HOME`). It survives `docker compose down`, upgrades and rebuilds; `docker compose down -v` deletes it.
- **Loopback only.** The port is published on `127.0.0.1:3000`. To use it from other devices, put an HTTPS reverse proxy in front (see [Network exposure](#network-exposure)) rather than publishing `0.0.0.0`.
- **Hardened.** Runs as the unprivileged `node` user (uid 1000) on a read-only root filesystem; only `/data` and two tmpfs mounts are writable. All capabilities are dropped and `no-new-privileges` is set.
- **Health.** `GET /api/health` needs no sign-in and answers only `{"ok":true}` (or 503 `{"ok":false}` when the database cannot be opened). `docker compose ps` shows the state.

Release images are signed with cosign (keyless) and carry build provenance; how to verify one is in [RELEASING.md](../RELEASING.md#verifying-a-release). To build from a checkout instead of pulling, run `docker compose up -d --build`.

## Native (Node)

Requires Node 22 or newer (24 recommended) and a C++ toolchain in case `better-sqlite3` has no prebuilt binary for your platform.

```bash
git clone https://github.com/sp1thas/pennyloom.git
cd pennyloom
npm ci
cp .env.example .env.local     # set TXN_HOME and optionally OPENROUTER_API_KEY
npm run build
npm start                      # http://localhost:3000
```

`npm run dev` starts the development server instead. Migrations run automatically on first database access; there is no separate step.

## Where data lives

`$TXN_HOME` (default `~/finance-data`; `/data` in Docker) holds `db.sqlite` and the normalised CSV of every imported statement, so an import can always be reproduced. Keep this directory out of any git repository and out of file-sync folders: SQLite and sync tools such as Syncthing do not mix. The Settings screen shows the resolved paths. Back it up with the tools in [backup.md](backup.md), never by copying `db.sqlite` while the app runs.

## Configuration

Every setting has a default; these environment variables are optional:

| variable | what it does |
| --- | --- |
| `TXN_HOME` | where the database and statements live (default `~/finance-data`) |
| `OPENROUTER_API_KEY` | OpenRouter key; can also be set in Settings |
| `LLM_BASE_URL`, `LLM_API_KEY` | an OpenAI-compatible endpoint instead of OpenRouter, such as Ollama or LM Studio |
| `OPENROUTER_MODEL_ALLOWLIST` | restrict the model list in Settings (comma-separated ids) |
| `OPENROUTER_APP_URL` | the `HTTP-Referer` sent to OpenRouter (default `http://localhost:3000`) |
| `PENNYLOOM_PASSWORD` | sets the sign-in password on first start, when none exists yet |
| `PENNYLOOM_BACKUP_INTERVAL_HOURS` | hours between scheduled snapshots (default 24, `0` turns them off) |
| `PENNYLOOM_BACKUP_KEEP` | how many scheduled and pre-migration snapshots to keep (default 7) |
| `PENNYLOOM_MCP_RATE_LIMIT` | MCP calls allowed per token per minute (default 120) |

## First run

The first visit asks for the one-time **setup code** and a password (at least 12 characters), stored only as a salted scrypt hash. The server prints the code to its log when it starts without a password, in a line like:

```
Pennyloom first-run setup code: 7K2Q-…
```

Find it in the terminal running `npm start`, with `docker logs pennyloom` (or `docker compose logs pennyloom`), or with `journalctl -u <service>`. Only someone who can read the server's log can set the first password, so it works from this machine and through a reverse proxy alike. The code works once; restarting before setup prints a new one. With `PENNYLOOM_PASSWORD` set, the password comes from the environment and no code is printed. From a clean database the Overview shows a **Getting started** checklist: create an account, set an API key or a local model endpoint, import your first statement.

**Load demo data** imports the synthetic statements bundled with the app through the same code as a real upload. It needs no API key and makes no network call, and **Remove demo data** takes it all out again.

Parsing, dedup, manual categorisation, the rule engine and export all work without any model. Only parser drafting, AI category suggestions and rule compilation need one; see [ai-data-flow.md](ai-data-flow.md) for what is sent.

## Sign-in

After setup, every page and API route requires signing in, except `/api/mcp`, which has its own bearer tokens ([mcp.md](mcp.md)).

- Sessions last 7 days and use an `HttpOnly`, `SameSite=Strict` cookie (`Secure` behind HTTPS). Each session is also recorded on the server (only a hash of its id), so signing out ends it for good: a copy of the cookie stops working too.
- **Settings → Sign-in and sessions** lists the active sessions (device, signed in, last seen), has **Sign out everywhere** (ends every session, this one included, without changing the password) and changes the password, which signs out every other browser.
- Every state-changing request must come from the same origin, which blocks cross-site request forgery.
- Repeated wrong passwords are slowed down (5 free attempts, then growing delays up to 15 minutes).
- Forgot the password? Stop the app and run `sqlite3 "$TXN_HOME/db.sqlite" "delete from settings where key in ('authPasswordHash','authSessionSecret')"`, then restart it and open `/setup` with the new setup code from the log.

## Network exposure

`npm start`, `npm run dev` and the compose file all bind to `127.0.0.1`, so the app is reachable only from the machine it runs on. If you deliberately need other devices to reach it (for example on a home server), run it behind a reverse proxy that terminates HTTPS; otherwise the password and your ledger cross the network in clear text. When a request arrives through a non-loopback host, the UI shows a warning banner. The banner is a safeguard, not access control. The risks of exposing it are in the [threat model](threat-model.md).

## Next steps

- [Importing statements](importing.md)
- [Rules and categories](rules.md)
- [Upgrading](upgrading.md)
