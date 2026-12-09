# Distribution: Umbrel, YunoHost, PikaPods and Unraid

Pennyloom ships as one image, `ghcr.io/sp1thas/pennyloom`. Home-server platforms list apps from their own catalogues, so each one needs a listing. The files are in [`deploy/`](../deploy). The maintainer submits them, and this page has the steps for each platform.

| platform | what is in this repo | how it gets listed |
| --- | --- | --- |
| Unraid | [`deploy/unraid/pennyloom.xml`](../deploy/unraid/pennyloom.xml), a Community Applications template | a template repository plus a support thread, submitted to Community Applications |
| Umbrel | [`deploy/umbrel/pennyloom/`](../deploy/umbrel/pennyloom), in the `umbrel-apps` package format | a PR to `getumbrel/umbrel-apps` (official store), or a community app store |
| YunoHost | [`deploy/yunohost/manifest.toml`](../deploy/yunohost/manifest.toml), a draft for a separate `pennyloom_ynh` repository | a native package (no Docker) in its own repository, then added to the YunoHost catalogue |
| PikaPods | nothing: PikaPods packages apps themselves | an email request (text below) |

`src/lib/__tests__/distribution.test.ts` checks that every file parses and matches the `Dockerfile` and `docker-compose.yml`: the image and its pinned release, port `3000`, the `/data` volume (`TXN_HOME`), the hardening, and the environment variables the app actually reads.

## What every listing has in common

- **Pinned image.** Every listing uses `ghcr.io/sp1thas/pennyloom:0.9.0-beta.1`, never `latest`. Release tags publish `linux/amd64` and `linux/arm64`. For a new release, update `RELEASE` in the test and the version in every file in `deploy/`; the test fails until they agree.
- **Data.** Everything lives in `/data` (`TXN_HOME`): the SQLite ledger, settings and the automatic snapshots in `/data/backups`. Each platform mounts it as persistent storage. The image runs as uid 1000.
- **Sign-in is always on.** A fresh install without a password prints a one-time setup code to the container log, and the browser setup page refuses to set the first password without it, so a stranger who reaches the app first cannot claim it. On a platform, digging the code out of the log is awkward and the app is reachable before you get there, so every listing sets the first password with `PENNYLOOM_PASSWORD` instead (and then no code is printed):
  - Unraid: a required, masked field.
  - Umbrel: the per-install `APP_PASSWORD`, which Umbrel shows to the user.
  - YunoHost: an install question.
  - PikaPods: an environment setting.

  `PENNYLOOM_PASSWORD` is only read while no password exists, so changing it later in Settings is safe.
- **Health.** `GET /api/health` needs no sign-in and answers only `{"ok":true}`. A platform can use it for liveness checks.
- **HTTPS.** The app serves plain HTTP on port 3000 and marks its session cookie `Secure` when the proxy sends `X-Forwarded-Proto: https`. The non-loopback warning banner appears on every platform by design.
- **MCP.** `/api/mcp` has its own read-only bearer tokens. Umbrel and YunoHost let that path past their own sign-in so MCP clients can reach it; every other path stays behind both the platform's login and the app's.

## Before submitting anywhere

1. Wait until `v0.9.0-beta.1` is released and the image is on GHCR. Check that both architectures are there:
   `docker buildx imagetools inspect ghcr.io/sp1thas/pennyloom:0.9.0-beta.1`
2. Note the **index digest** (`Digest:` at the top of that output). Umbrel needs it.
3. Take the screenshots listed [below](#screenshots), with demo data only.
4. Optional: replace `deploy/assets/icon.svg` and `icon.png`, a simple placeholder coin-and-loom mark, with a final logo. The Unraid template links the PNG from `main`.

## Unraid

The template uses bridge networking, port 3000, `/mnt/user/appdata/pennyloom` → `/data`, and a required masked `PENNYLOOM_PASSWORD`. Optional fields hold the model keys and the backup settings. `ExtraParams` adds the compose hardening: `--read-only`, tmpfs for `/tmp` and `/app/.next/cache`, `--cap-drop=ALL`, `no-new-privileges` and `--init`.

Unraid creates appdata folders as root, but the image runs as uid 1000. The Overview tells users to run `chown 1000:1000 /mnt/user/appdata/pennyloom` before the first start. A PUID/PGID-style entrypoint would remove that step, but it would change the image, so it is out of scope here.

Steps:

1. **Test locally.** On an Unraid server, save the template as `/boot/config/plugins/dockerMan/templates-user/my-pennyloom.xml`:
   `wget -O … https://raw.githubusercontent.com/sp1thas/pennyloom/main/deploy/unraid/pennyloom.xml`
   Then go to Docker → Add Container → pick *pennyloom*, set a password, create and chown the appdata folder, and apply. Check that the WebUI opens, the password works, **Load demo data** works, and the data survives a container update.
2. **Support thread.** Open a thread for Pennyloom in the Unraid forums under *Docker Containers*. Community Applications requires one. Put its URL in `<Support>` if you want it there instead of GitHub issues.
3. **Template repository.** Community Applications reads templates from a GitHub repository. Either register this repository, whose only XML file is the template, or copy the template into a dedicated `sp1thas/unraid-templates` repository and update `<TemplateURL>`.
4. **Submit.** Use the Community Applications submission process described in its support thread and the Unraid docs ("Community Applications" → publishing templates). You give the template repository and the support thread. Moderators review it, and the app then shows up in the Apps tab. These links were not checked from here; follow the current instructions in the CA thread.

## Umbrel

`deploy/umbrel/pennyloom/` is the package folder, laid out as in `getumbrel/umbrel-apps`:

- **`umbrel-app.yml`.**
  - `manifestVersion: 1`, `id: pennyloom`, category `finance`, version `0.9.0-beta.1`.
  - `port: 8573`, which is the host port Umbrel serves the app on.
  - `deterministicPassword: true`, so Umbrel shows the generated password.
  - `gallery: []` and no `icon`, as the official store requires (Umbrel hosts those assets).
  - `submission` is a `FIXME` placeholder.
- **`docker-compose.yml`.**
  - `app_proxy` points at `pennyloom_web_1:3000`.
  - Umbrel's own sign-in stays on, with `PROXY_AUTH_WHITELIST: "/api/mcp"` as the only exception.
  - The `web` service maps `${APP_DATA_DIR}/data:/data` and sets `PENNYLOOM_PASSWORD: ${APP_PASSWORD}`.
  - It keeps the read-only root filesystem, tmpfs, `cap_drop` and `no-new-privileges`, and has no `build:` key.
- **`data/.gitkeep`.** Umbrel installs package folders owned by uid 1000, so `/data` is writable for the image's user.

This follows the format documented in the `umbrel-apps` repository's packaging guide (`.agents/skills/umbrel-package-app`), read in December 2026:

- `APP_HOST` is `<app-id>_<service>_1`.
- Images are pinned as `repo:tag@sha256:<multi-arch index digest>`.
- `APP_PASSWORD` is wired in through `deterministicPassword`.
- Umbrel auth stays on by default.

The same README said the official store had **paused new app submissions**; the date for reopening was not announced.

Steps:

1. **Pin the digest.** In `docker-compose.yml`, change the image to `ghcr.io/sp1thas/pennyloom:0.9.0-beta.1@sha256:<index digest>`. The test accepts an optional digest.
2. **Check the port.** Search `umbrel-apps` for `port: 8573`. If another app uses it, pick a free one and change it here too.
3. **Test on umbrelOS.** Use a test Umbrel or a VM, following the `umbrel-test-app` guide in `umbrel-apps`. Install the app, sign in with the password Umbrel shows, load demo data, then restart and update the app and confirm the data is still there. Check that `/api/mcp` answers with a token, and that `PROXY_AUTH_WHITELIST` matches it exactly; if not, use `/api/mcp*`.
4. **Submit.**
   - **Official store (when submissions reopen):** fork `getumbrel/umbrel-apps` and copy `deploy/umbrel/pennyloom` to `pennyloom/` at the root. Set `submission` to the PR URL and open the PR with the description below, a 256×256 icon (`deploy/assets/icon.svg`) and 3 to 5 gallery images, 1440×900. Until then, upvote or open an app request in that repository.
   - **Community app store (available now, no review):** create a repository from `getumbrel/umbrel-community-app-store`. Set the store `id` (for example `sp1thas`) and `name` in `umbrel-app-store.yml`. Copy the package as `sp1thas-pennyloom/` with `id: sp1thas-pennyloom` and `APP_HOST: sp1thas-pennyloom_web_1`. Set `icon` and `gallery` to full image URLs, and set `submission` to the store repository. Users add the store by its URL.

## YunoHost

YunoHost apps are **native packages, not containers**, and each one lives in its **own repository**, here `pennyloom_ynh` (for the catalogue, eventually under the `YunoHost-Apps` organisation). This repository only holds the draft manifest, kept in sync by the test. The draft:

- `packaging_format = 2`, `helpers_version = "2.1"`, YunoHost ≥ 12, amd64 and arm64.
- Version `0.9.0-beta.1~ynh1`, with the source set to the GitHub release tarball of `v0.9.0-beta.1`. Its `sha256` is still a `FIXME`.
- Install questions: domain, path (must be `/`, since the app has no basePath), the main permission (`admins` by default, because this is finance data) and the first sign-in password.
- Resources: system user, install dir, data dir (`TXN_HOME`), port 3000 by default, and the apt packages `build-essential python3 sqlite3` for the native better-sqlite3 build.
- An extra `mcp` permission on `/api/mcp` for visitors, with no tile and no auth header.
- `ldap = false` and `sso = false`: Pennyloom has its own single-user sign-in.

The rest of `pennyloom_ynh` still has to be written, starting from `YunoHost/example_ynh`:

| file | content |
| --- | --- |
| `scripts/_common.sh` | `nodejs_version=24` |
| `scripts/install` | fail unless `$path` is `/`; `ynh_setup_source --dest_dir="$install_dir"`; `ynh_nodejs_install`; `npm ci` and `npm run build` as the app user; write `.env` and the systemd unit; `ynh_config_add_nginx`; start the service and wait for `/api/health` |
| `conf/systemd.service` | `ExecStart=… node_modules/.bin/next start -H 127.0.0.1 -p __PORT__` in `__INSTALL_DIR__`, `EnvironmentFile=__INSTALL_DIR__/.env`, the usual YunoHost sandboxing (`ProtectSystem=full`, `PrivateTmp=yes`, `NoNewPrivileges=yes`, `ReadWritePaths=__DATA_DIR__`) |
| `conf/.env` | `NODE_ENV=production`, `NEXT_TELEMETRY_DISABLED=1`, `TXN_HOME=__DATA_DIR__`, `PENNYLOOM_PASSWORD=__PASSWORD__` (ignored once a password exists; the upgrade script can drop it) |
| `conf/nginx.conf` | `proxy_pass http://127.0.0.1:__PORT__;` with `Host $host`, `X-Forwarded-Proto $scheme`, `client_max_body_size 8M` (the app caps uploads at 6 MB) |
| `scripts/upgrade` | stop, `ynh_setup_source`, `npm ci` and build again, start; the app snapshots the database before any migration |
| `scripts/backup`, `scripts/restore` | `ynh_backup "$data_dir"` plus install dir and configs; stop the service before restoring the database |
| `scripts/remove` | remove service, nginx config and nodejs; the data dir stays unless `--purge` |
| `scripts/change_url` | refuse any path other than `/` |
| `doc/DESCRIPTION.md`, `doc/ADMIN.md` | the description below; in ADMIN, how to reset the password and where backups are |
| `tests.toml` | package_check: install with path `/`, upgrade, backup/restore |

Steps:

1. Create `sp1thas/pennyloom_ynh` from `example_ynh`, copy `deploy/yunohost/manifest.toml`, fill in `sha256` (`curl -L <url> | sha256sum`) and write the files above.
2. Test on a YunoHost VM: `yunohost app install https://github.com/sp1thas/pennyloom_ynh`. Then run `package_check`.
3. Ask to move the repository into the `YunoHost-Apps` organisation, and open a PR on `YunoHost/apps` adding a `pennyloom` entry to `apps.toml`, following the packaging docs current at the time. The level-based catalogue checks run on that PR.

## PikaPods

PikaPods packages and hosts apps themselves; there is no file to submit. Their site lists `hello@pikapods.com` and a feedback board (`feedback.pikapods.com`). Its FAQ mentions a 20% revenue share for open source developers who ask for it through the same address. Send the request from your own account:

> **Subject:** App request: Pennyloom (open source, AGPL-3.0), with revenue share
>
> Hello PikaPods team,
>
> I maintain Pennyloom (https://github.com/sp1thas/pennyloom), a local-first bank statement categoriser. Users upload CSV/XLSX statements from any bank, review AI-suggested categories and approved rules, and export one categorised CSV. I would like it to be offered on PikaPods, and I am interested in the revenue-sharing programme for open source developers.
>
> Container details:
> - Image: `ghcr.io/sp1thas/pennyloom:0.9.0-beta.1` (multi-arch amd64/arm64, signed release tags; semver tags for later releases)
> - Port: 3000 (HTTP)
> - Persistent volume: `/data` (SQLite database, settings, automatic snapshots). Runs as uid 1000 and works on a read-only root filesystem with tmpfs on `/tmp` and `/app/.next/cache`.
> - Health check: `GET /api/health` returns `{"ok":true}`, no auth
> - Required setting: `PENNYLOOM_PASSWORD` (sign-in password, at least 12 characters; without it, browser setup needs the one-time code from the container log, which is awkward behind a platform proxy)
> - Optional settings: `OPENROUTER_API_KEY`, or `LLM_BASE_URL` and `LLM_API_KEY` for any OpenAI-compatible endpoint; `PENNYLOOM_BACKUP_INTERVAL_HOURS`, `PENNYLOOM_BACKUP_KEEP`
> - Resources: about 300 MB RAM at rest; 1 CPU is enough. No database server.
> - Behind HTTPS it uses `X-Forwarded-Proto` for secure cookies.
>
> Docs: https://github.com/sp1thas/pennyloom#docker. Happy to adjust anything you need.
>
> Thanks,
> sp1thas

## Paste-ready descriptions

**Name:** Pennyloom

**Tagline (≤ 60 characters):** Categorise bank statements locally, export one clean CSV

**Short (one paragraph):** Pennyloom is a local-first bank statement categoriser. Upload the CSV or XLSX statements your banks already give you, review AI-suggested categories and plain-language rules you approve, and export one categorised CSV. The model is optional and pluggable (OpenRouter or a local server such as Ollama), and your ledger stays in a SQLite database on your own server.

**Long:** use the `description` in [`deploy/umbrel/pennyloom/umbrel-app.yml`](../deploy/umbrel/pennyloom/umbrel-app.yml). It covers parsers drafted once per format with deterministic imports, dedup and transfer pairing, COICOP 2018 categories, rules tested against history, analytics, reports, budgets, read-only MCP and the single CSV export.

**Category:** Finance (Umbrel), Productivity (Unraid), Finance or "Productivity and management" (YunoHost).

**Licence:** AGPL-3.0-only. **Source:** https://github.com/sp1thas/pennyloom. **Support:** https://github.com/sp1thas/pennyloom/issues.

## Screenshots

Take these on a fresh install with **Load demo data** only (synthetic fixtures, never real statements), in the dark theme, with a 1440×900 browser window (Umbrel's gallery size; the others accept it too):

1. Overview with the demo data loaded: totals and the first-run checklist ticked.
2. Import: the parser draft step for an uploaded statement, with the "what will be sent to the model" preview.
3. Review: suggested categories waiting for approval.
4. Rules: a plain-language rule with its test against history (matches, conflicts, samples).
5. Analytics: spend by category and month.
6. Reports: the monthly report with budget versus actual.
7. Transfers: a matched internal transfer pair.
8. Settings: model endpoint (local server) and the monthly spend cap.

Optional: the same Overview in the light theme and in Greek.

## After the listings are live

Record each listing's link in issue #37: the Unraid CA entry, the Umbrel PR or community store, the YunoHost catalogue entry and the PikaPods app page. Note any install problems found during testing, then close the issue.
