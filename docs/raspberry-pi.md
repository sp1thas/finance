# Raspberry Pi 5

Pennyloom is meant to run on a Raspberry Pi 5 with an NVMe drive, as a small always-on home server. This page covers both ways to install it, Docker and native, and the caveats that matter on a Pi.

> **Status.** The arm64 build is verified in CI on a native arm64 runner (`ubuntu-24.04-arm`, see [`.github/workflows/arm64.yml`](../.github/workflows/arm64.yml)). That job compiles better-sqlite3 from source, runs the whole test suite, and times real imports of the synthetic fixtures against `npm start` and inside the arm64 image. A run on physical Pi 5 hardware is still pending; the [checklist below](#verifying-on-your-pi) is how to do it and report the numbers.

## What you need

- A **Raspberry Pi 5** with 4 GB or more. 2 GB runs the app but is tight for a native `npm run build`, so use Docker there.
- An **NVMe SSD** on an M.2 HAT, ideally also the boot drive. Keep `TXN_HOME` on it, never on the SD card (see [Caveats](#caveats)).
- **Raspberry Pi OS (64-bit)**, Bookworm or later, or another arm64 distribution. 32-bit (armhf) is not supported: there is no armv7 image and no prebuilt better-sqlite3 for it.
- The official 27 W power supply. NVMe drives under load are where weaker supplies cause trouble.

## Option 1: Docker (recommended)

The published image is multi-arch, so the same `docker-compose.yml` pulls the `linux/arm64` variant. Nothing is compiled on the Pi.

```bash
# Docker Engine and the compose plugin (see docs.docker.com/engine/install/debian for the apt route)
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"   # log out and back in

git clone https://github.com/sp1thas/pennyloom.git && cd pennyloom
echo "PENNYLOOM_PASSWORD=choose-a-long-password" > .env   # or set it on first visit
docker compose pull && docker compose up -d
```

- The data volume lives under Docker's data root (`/var/lib/docker` by default). If the Pi boots from the SD card and the NVMe is mounted elsewhere, move Docker's `data-root` to the NVMe, or replace the named volume with a bind mount on the NVMe that is owned by uid 1000.
- The compose file publishes on `127.0.0.1:3000` only. To use Pennyloom from other devices on your network, put an HTTPS reverse proxy (Caddy, nginx) in front, as the README's "Network exposure" section explains. Do not just change the bind to `0.0.0.0`.
- Everything in the README's Docker section applies here too: hardening, health, backups and upgrades.

## Option 2: native install

1. **Node 22 or newer.** Debian's own `nodejs` package is too old on Bookworm. Use the NodeSource packages or `nvm`:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
   nvm install 22
   ```

2. **Install and build:**

   ```bash
   git clone https://github.com/sp1thas/pennyloom.git && cd pennyloom
   npm ci
   cp .env.example .env.local   # set TXN_HOME to a directory on the NVMe
   npm run build
   npm start                    # http://127.0.0.1:3000
   ```

3. **better-sqlite3.** Version 13 ships a prebuilt `linux-arm64` binary, so `npm ci` needs no compiler on a 64-bit Pi OS. If the prebuilt binary fails to load (for example on an unusual libc), build it from source:

   ```bash
   sudo apt install -y build-essential python3
   cd node_modules/better-sqlite3
   node "$(npm prefix -g)/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js" rebuild --release --force_build=1
   ```

   On a Pi 5 the compile takes a few minutes; CI does the same on every pull request.

4. **Run it as a service** so it starts on boot. A minimal systemd unit, at `/etc/systemd/system/pennyloom.service`:

   ```ini
   [Unit]
   Description=Pennyloom
   After=network.target

   [Service]
   User=pi
   WorkingDirectory=/home/pi/pennyloom
   Environment=NODE_ENV=production
   Environment=TXN_HOME=/mnt/nvme/finance-data
   Environment=NEXT_TELEMETRY_DISABLED=1
   # The node binary from `command -v node`; calling next directly avoids npm writing logs to $HOME.
   ExecStart=/home/pi/.nvm/versions/node/v22.21.1/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1
   Restart=on-failure
   NoNewPrivileges=true
   ProtectSystem=strict
   ReadWritePaths=/mnt/nvme/finance-data /home/pi/pennyloom/.next/cache
   PrivateTmp=true

   [Install]
   WantedBy=multi-user.target
   ```

   Adjust the user, paths and Node version, then run `sudo systemctl enable --now pennyloom`.

## Memory and performance

- At runtime the server needs a few hundred MiB. On the arm64 CI runner, after the import benchmark, `npm start` used about 270 MiB RSS and the container about 215 MiB. Every run records these figures in the job summary. A 4 GB Pi has plenty of headroom.
- On that runner (4 Neoverse-N2 cores), compiling better-sqlite3 from source took 85 s, and the generated 5,000-row statement imported in about 1.1 s, natively and in the image. All five fixtures together took about 0.35 s.
- `npm run build` is the most memory-hungry step. On a 2 GB board it can run out of memory without swap; prefer the Docker image there.
- Imports are deterministic and local, so the Pi only parses, deduplicates and writes. Calls to a model (parser drafting, suggestions, rule compilation) go to OpenRouter or the endpoint you configured and are bounded by the network and the model, not the Pi. Running a local model on the same Pi is possible through an OpenAI-compatible server ([llm-endpoints.md](llm-endpoints.md)), but expect it to be slow.
- The benchmark (`scripts/import-benchmark.ts`) imports every synthetic fixture plus a generated 5,000-row statement through the real upload and import path. CI's arm64 numbers are in the pull request that added this page and in every `arm64` workflow run summary. Expect a Pi 5 to be slower than a cloud arm64 runner.

## Caveats

- **SD-card wear.** SQLite in WAL mode writes on every change, and the scheduled snapshots copy the whole database daily. On an SD card that is steady wear, and a worn card corrupts data silently. Keep `TXN_HOME` (or the Docker data root) on the NVMe, and keep a copy of `$TXN_HOME/backups` on another device.
- **No network filesystems.** Do not put `TXN_HOME` on NFS, SMB/CIFS or a sync folder (Syncthing, Dropbox). WAL needs shared-memory locking that network filesystems do not provide reliably, which leads to corruption or "database is locked" errors. Use a local disk and copy the snapshots elsewhere.
- **Swap.** Raspberry Pi OS sets up a small swap file by default. For a native build on a low-memory board, raise it temporarily (`/etc/dphys-swapfile`, `CONF_SWAPSIZE`) and put it on the NVMe, not the SD card. The running app does not need swap on 4 GB or more.
- **Building better-sqlite3.** Only needed if the prebuilt binary does not load, see step 3 above. It needs `build-essential` and `python3`, and the Docker image already does it in its build stage.
- **Clock.** Snapshot times and import dates come from the system clock. The Pi 5 has an RTC, but without its battery it relies on NTP after a cold boot. Make sure time sync is on (`timedatectl`).
- **Exposure.** A home server tends to drift onto the network. Read [threat-model.md](threat-model.md), section "When it is exposed", before opening it to other devices.

## Verifying on your Pi

To confirm a real Pi 5 and share the result, open an issue or comment on the Raspberry Pi issue with the output of these steps:

1. `uname -m` (must say `aarch64`), `cat /proc/device-tree/model`, `free -h`, and `node --version` for a native install.
2. Start a **fresh** server with an empty `TXN_HOME`, native or Docker, and copy the setup code it prints to its log. The benchmark completes first-run setup itself with that code.
3. From a checkout with dev dependencies installed (`npm ci`), run:

   ```bash
   npx tsx scripts/import-benchmark.ts --url http://127.0.0.1:3000 --setup-code <code from the log> --label "Pi 5, native"   # or "Pi 5, docker"
   ```

4. Note the server's memory afterwards: `docker stats --no-stream` for Docker, or `ps -o rss,args -C node` for native.

The benchmark uses only synthetic data and needs no API key.
