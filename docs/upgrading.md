# Upgrading

## From v0.4.0 to 0.9.0-beta.1

v0.4.0 here means a build from the end of the install-and-onboarding milestone: Docker image, demo data, backups, pluggable endpoint and cost caps, database schema version 7. 0.9.0-beta.1 is schema version 8. If you are unsure what you run, the schema version is in the database itself:

```bash
sqlite3 "$TXN_HOME/db.sqlite" 'PRAGMA user_version;'   # 7 for v0.4.0, 8 after the upgrade
```

The same steps work from any earlier build: every migration since schema 1 is applied in order.

### 1. Back up first

Pennyloom snapshots the database itself before migrating (step 3), but take your own copy first and keep it off the machine:

- **In the app:** Settings → Backups → **Back up now**, and **Download config** for the JSON of accounts, parsers, rules, categories and context.
- **Native install:** `npm run backup -- --config pennyloom-config.json`.
- **Docker:** Settings → Backups → Back up now; the snapshot lands in `/data/backups` on the `pennyloom-data` volume.

Never copy `db.sqlite` by hand while the app runs (WAL mode; see [backup.md](backup.md)).

### 2. Update

**Docker.** Images are tagged by version. Pre-releases get no `latest` tag, so set the version explicitly in `docker-compose.yml`:

```yaml
    image: ghcr.io/sp1thas/pennyloom:0.9.0-beta.1
```

Then:

```bash
docker compose pull
docker compose up -d
```

You can check the image signature before starting it ([RELEASING.md](../RELEASING.md#verifying-a-release)). Final releases will also get `X.Y` and `latest` tags; pinning a full version stays the recommended way.

**Native.** Stop the server, then:

```bash
git fetch --tags
git checkout v0.9.0-beta.1
npm ci
npm run build
npm start
```

Node 22 or newer is still required.

### 3. Migrations run automatically

On the first start the new version sees schema 7, writes a `pre-migration` snapshot to `$TXN_HOME/backups/` and then applies migration 8, in a transaction. The log says so:

```
[pennyloom] migrating the database from schema 7 to 8; backup at …/pennyloom-…-pre-migration.sqlite
```

Migration 8 only adds three nullable columns to `statements` (opening balance, closing balance and where they came from), so nothing is rewritten. Released migrations are pinned by hash in the test suite (`src/db/__tests__/migrate.test.ts`) and cannot be edited after release, and `src/db/__tests__/upgrade-v0.4.0.test.ts` builds a database with the frozen v0.4.0 migration set, fills it with synthetic rows, opens it with the current code and checks that the snapshot is taken and every row survives.

### 4. What changes for you

Security defaults are unchanged from v0.4.0, and the upgrade keeps your existing settings:

- **Sign-in** stays required for every page and API route (scrypt password hash, `HttpOnly`/`SameSite=Strict` session cookie, same-origin checks). Your password carries over. Sessions do not: from 0.9.0-beta.1 every session is also recorded on the server so it can be revoked (sp1thas/pennyloom#116), and cookies issued by earlier builds are refused, so every browser signs in once more after the upgrade. A database from a build before sign-in existed asks for a password on the first visit, together with the one-time setup code the server prints to its log, or takes `PENNYLOOM_PASSWORD`.
- **Loopback bind** stays the default: `npm start` listens on `127.0.0.1`, and compose publishes on `127.0.0.1:3000`.
- **MCP tokens** stay hashed, named and read-only; existing tokens keep working.
- **Model calls** keep the cost confirm dialog; redaction stays off unless you turned it on; the monthly spend cap stays as you set it.
- **Backups** keep running every 24 hours with 7 kept (`PENNYLOOM_BACKUP_INTERVAL_HOURS`, `PENNYLOOM_BACKUP_KEEP`).

New in this release, with these defaults:

- **Language and theme:** English and the system theme. Change them under Settings → Language and appearance (stored in cookies and in the `settings` table; no schema change).
- **Balance reconciliation:** existing statements have no opening or closing balance until you enter them on Accounts; nothing is flagged until then.
- **Greek 30% e-spending tracker** and **reports:** read from the ledger you already have; no choices are stored until you make them.
- **Parser files:** export and import are new actions; nothing changes for existing parsers.

### 5. Rolling back

Pointing the old version at the upgraded database does not work: v0.4.0 sees schema 8, which is newer than it understands, and refuses to open it. A rollback is therefore a restore of the `pre-migration` snapshot.

**Native:**

```bash
# stop 0.9.0-beta.1, go back to the old code
git checkout <the commit or tag you ran before>
npm ci && npm run build
# put back the snapshot taken just before the migration (the current database is kept as a pre-restore snapshot)
npm run restore -- "$TXN_HOME/backups/pennyloom-<time>-pre-migration.sqlite" --force
npm start
```

**Docker:** set the previous image in `docker-compose.yml`, then swap the snapshot in as described in the README ([Docker → Backups](../README.md#docker)), using the `pre-migration` snapshot, and `docker compose up -d`.

Anything entered after the upgrade is lost by a rollback, except what is in a config backup you take before restoring (`npm run backup -- --config after-upgrade.json`); restoring that file later adds back accounts, parsers, rules, categories and context without overwriting anything.
