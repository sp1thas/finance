# Backup and restore

Everything Pennyloom knows lives in `$TXN_HOME/db.sqlite` (default `~/finance-data`). The database runs in WAL mode, so **copying `db.sqlite` by hand while the app runs can give you a torn, unusable copy**. Use the tools below instead.

There are two kinds of backup:

| | Snapshot (`.sqlite`) | Config (`.json`) |
| --- | --- | --- |
| What | The whole database: transactions, statements, rules, parsers, transfers, context, budgets, settings, MCP tokens, history | Accounts, parsers, rules, your own categories, household and person context, budget caps |
| How it is made | SQLite `VACUUM INTO`, a consistent copy taken while the app runs | A JSON export |
| Restore | Replaces the database (app stopped) | Merges: adds what is missing, never overwrites |
| Use it for | Disaster recovery, moving to a new machine | Carrying your set-up into a fresh install, sharing parsers between your own installs |

Snapshots contain your full ledger and, like the database itself, are **not encrypted**. Keep them somewhere only you can read. A snapshot is a full copy, so it also holds the OpenRouter key (if you entered it in Settings), the sign-in password hash and the session secret. The config file holds no transactions and none of those secrets, but it does hold your context (salary, household facts); treat it the same way.

## Snapshots

Snapshots are written to `$TXN_HOME/backups/` as `pennyloom-<UTC time>-<reason>.sqlite`. The reason is one of:

- `manual`: you asked for it (Settings, the API or `npm run backup`). Never deleted automatically.
- `scheduled`: taken automatically while the server runs, every `PENNYLOOM_BACKUP_INTERVAL_HOURS` hours (default 24; `0` turns it off). The newest `PENNYLOOM_BACKUP_KEEP` are kept (default 7).
- `pre-migration`: taken automatically before a new version of Pennyloom upgrades the database schema. The newest `PENNYLOOM_BACKUP_KEEP` are kept.
- `pre-restore`: the database a restore replaced. Never deleted automatically.

Ways to take one now:

- **Settings → Backups → Back up now.**
- **Command line:** `npm run backup` (uses `TXN_HOME`). Add `--config pennyloom-config.json` to write the config backup at the same time.
- **API:** `POST /api/backup` (signed-in session, same origin). `GET /api/backup` lists snapshots and the schedule.

Copy snapshots off the machine (an encrypted external disk, for example) if you want protection against losing the disk itself.

## Restoring a snapshot

1. **Stop Pennyloom.** The restore refuses to run while the app holds the database open.
2. Restore:

   ```bash
   # into an empty data directory (a new machine, a fresh TXN_HOME)
   TXN_HOME=~/finance-data npm run restore -- /path/to/pennyloom-2026-01-31T03-00-00-000Z-scheduled.sqlite

   # over an existing database
   npm run restore -- /path/to/snapshot.sqlite --force
   ```

   Without `--force` the restore will not touch an existing `db.sqlite`. With `--force` the current database is first saved as a `pre-restore` snapshot in `$TXN_HOME/backups/`, so a restore can always be undone by restoring that file.
3. Start Pennyloom again.

Before anything is replaced the snapshot is checked: it must be an intact SQLite file (`PRAGMA quick_check`), a Pennyloom database, and not from a newer Pennyloom. A snapshot from an older version is restored as is and upgraded straight away, with its own `pre-migration` snapshot.

## Config backup (JSON)

- **Export:** Settings → Backups → Download config, `GET /api/backup/config`, or `npm run backup -- --config out.json`.
- **Restore:** Settings → Backups → Restore config, `POST /api/backup/config` with the file as the JSON body, or `npm run restore -- --config in.json`.

Restoring a config file never overwrites or deletes anything:

- an account that already exists (same organisation, person, type and currency) is reused, and its parsers attach to it;
- parsers, rules, categories and context rows that already exist are skipped, so your current values win;
- a parser whose spec, or a rule whose matcher, fails validation (including the regex safety guard) is skipped;
- rules keep the status they had when exported, since you approved them yourself.

The result lists how many rows of each kind were added and skipped. Running the same restore twice adds nothing the second time.

## Schema versions

The database records its schema version in `PRAGMA user_version`.

- When a newer Pennyloom opens an older database it first writes a `pre-migration` snapshot, then upgrades. If an upgrade goes wrong, restore that snapshot with the previous version of Pennyloom.
- Pennyloom refuses to open a database whose schema version is newer than it understands (for example after downgrading). The app's pages and API then answer with a message naming both versions (the server log has the same message and the file path), and nothing is written. Upgrade Pennyloom again, or restore a snapshot made by the version you are running.
