/**
 * README and docs screenshots (and an optional GIF of the main flow) from a fresh, throwaway
 * Pennyloom with the synthetic demo data. Nothing here touches real data or the network beyond
 * the local server.
 *
 *   npx playwright install chromium     # once
 *   npm run build
 *   npm run screenshots -- [--out docs/assets] [--gif] [--url http://127.0.0.1:3000 --setup-code XXXX-...]
 *
 * Without --url it starts `next start` itself on a free port with a new temporary TXN_HOME, reads
 * the one-time setup code from its output and deletes that directory afterwards. With --url the
 * server must be fresh (no password yet) and `--setup-code` (or `PENNYLOOM_SETUP_CODE`) is the code
 * it printed. Either way it completes first-run setup with a random throwaway password, clicks **Load demo data**,
 * adds a few rules and a synthetic income for the e-spending tracker, imports one more synthetic
 * statement through the wizard, and captures every screen at 1440x900.
 *
 * Output: `<out>/screenshots/*.webp` (needs `cwebp`; PNGs are kept when it is missing) and, with
 * --gif, `<out>/main-flow.gif` (needs `ffmpeg`). The browser is Playwright's Chromium; set
 * PLAYWRIGHT_CHROMIUM_PATH to use another Chromium build. The demo video (`scripts/demo-video.ts`)
 * reuses `startServer`, `prepare`, `api` and `newContext` from here.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

export const VIEWPORT = { width: 1440, height: 900 };

type Options = { out: string; gif: boolean; url: string | null; setupCode: string };

function parseArgs(argv: string[]): Options {
  const options: Options = { out: "docs/assets", gif: false, url: null, setupCode: process.env.PENNYLOOM_SETUP_CODE ?? "" };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--out") options.out = argv[++i];
    else if (flag === "--gif") options.gif = true;
    else if (flag === "--url") options.url = argv[++i].replace(/\/$/, "");
    else if (flag === "--setup-code") options.setupCode = argv[++i];
    else throw new Error(`Unknown argument ${flag}`);
  }
  if (options.url && !options.setupCode) throw new Error("--url needs --setup-code: copy it from that server's log");
  return options;
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => done(port));
    });
  });
}

async function waitForHealth(url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`Server at ${url} did not become healthy`);
}

/**
 * Starts the production build on a free loopback port with a new temporary TXN_HOME. `env` adds to
 * (or overrides) the server environment; the demo video points LLM_BASE_URL at its replay.
 */
export async function startServer(env: Record<string, string> = {}): Promise<{ url: string; stop: () => void; setupCode: string }> {
  const home = mkdtempSync(join(tmpdir(), "pennyloom-shots-"));
  const port = await freePort();
  const child: ChildProcess = spawn(
    process.execPath,
    [resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      env: {
        ...process.env,
        TXN_HOME: home,
        PENNYLOOM_PASSWORD: "",
        OPENROUTER_API_KEY: "",
        LLM_BASE_URL: "",
        LLM_API_KEY: "",
        PENNYLOOM_BACKUP_INTERVAL_HOURS: "0",
        ...env,
      },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  // A fresh install prints its one-time setup code to stdout (#115).
  let setupCode = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    const match = /Pennyloom first-run setup code: ([0-9A-Z-]+)/.exec(chunk);
    if (match) setupCode = match[1];
  });
  const url = `http://127.0.0.1:${port}`;
  const stop = () => {
    child.kill("SIGTERM");
    rmSync(home, { recursive: true, force: true });
  };
  try {
    await waitForHealth(url);
    for (let i = 0; !setupCode && i < 100; i += 1) await new Promise((done) => setTimeout(done, 100));
    if (!setupCode) throw new Error("The server printed no first-run setup code");
  } catch (error) {
    stop();
    throw error;
  }
  return { url, stop, setupCode };
}

/** A synthetic March export of the demo checking account, in the same shape as the January one. */
export function marchStatement(): string {
  const rows = [
    ["2026-03-02", "CARD PAYMENT CORNER GROCER", "-31.80"],
    ["2026-03-03", "CARD PAYMENT SAMPLE CAFE", "-3.90"],
    ["2026-03-05", "ACME PAYROLL MARCH", "1500.00"],
    ["2026-03-06", "CARD PAYMENT TRAM PASS", "-30.00"],
    ["2026-03-10", "CARD PAYMENT SAMPLE CAFE", "-4.20"],
    ["2026-03-14", "CARD PAYMENT BOOK NOOK", "-18.50"],
    ["2026-03-17", "CARD PAYMENT CORNER GROCER", "-56.35"],
    ["2026-03-21", "CARD PAYMENT STREAMING SERVICE", "-9.99"],
    ["2026-03-24", "CARD PAYMENT SAMPLE CAFE", "-4.50"],
    ["2026-03-28", "CARD PAYMENT CORNER GROCER", "-44.10"],
  ];
  let balance = 2058.95;
  const lines = ["Date,Description,Amount,Balance"];
  for (const [date, description, amount] of rows) {
    balance = Math.round((balance + Number(amount)) * 100) / 100;
    lines.push(`${date},${description},${amount},${balance.toFixed(2)}`);
  }
  return `${lines.join("\n")}\n`;
}

export async function api(page: Page, url: string, method: "POST" | "PATCH" | "PUT", path: string, data: unknown) {
  const response = await page.request.fetch(`${url}${path}`, {
    method,
    data,
    headers: { origin: url, "content-type": "application/json" },
  });
  if (!response.ok()) throw new Error(`${method} ${path}: ${response.status()} ${await response.text()}`);
  return response.json();
}

/** First-run setup with a throwaway password, demo data, a few rules and a synthetic income. */
export async function prepare(page: Page, url: string, setupCode: string): Promise<void> {
  const password = randomBytes(18).toString("base64url");
  await page.goto(`${url}/setup`);
  await page.locator('input[autocomplete="one-time-code"]').fill(setupCode);
  const fields = page.locator('input[type="password"]');
  await fields.nth(0).fill(password);
  await fields.nth(1).fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((target) => !target.pathname.startsWith("/setup"));

  await page.goto(`${url}/`);
  await page.getByRole("button", { name: "Load demo data" }).first().click();
  await page.getByRole("button", { name: "Remove demo data" }).first().waitFor({ timeout: 60_000 });

  const rules: { promptText: string; field: string; value: string; categoryPath: string; status: string }[] = [
    {
      promptText: "Corner Grocer card payments are the weekly supermarket shop.",
      field: "description",
      value: "CORNER GROCER",
      categoryPath: "Expenses:Food:Food:Ready-made-food:Supermarket",
      status: "approved",
    },
    {
      promptText: "Sample Cafe is the morning coffee.",
      field: "description",
      value: "SAMPLE CAFE",
      categoryPath: "Expenses:Restaurants:Food-serving:Restaurants-cafes:Coffee",
      status: "approved",
    },
    {
      promptText: "The monthly tram pass is rail transport.",
      field: "description",
      value: "TRAM PASS",
      categoryPath: "Expenses:Transport:Passenger-transport:Rail",
      status: "approved",
    },
    {
      promptText: "Acme payroll is the net salary.",
      field: "description",
      value: "ACME PAYROLL",
      categoryPath: "Income:Salary:Net-salary",
      status: "approved",
    },
    {
      promptText: "Streaming Service is a cultural subscription.",
      field: "description",
      value: "STREAMING SERVICE",
      categoryPath: "Expenses:Recreation:Recreational-services:Cultural-services",
      status: "proposed",
    },
  ];
  for (const rule of rules) {
    await api(page, url, "POST", "/api/rules", {
      promptText: rule.promptText,
      matcher: { all: [{ field: rule.field, op: "contains", value: rule.value }], any: [] },
      categoryPath: rule.categoryPath,
      status: rule.status,
      applyToExisting: rule.status === "approved",
    });
  }

  // The demo's internal transfers: confirm the confident pairs, as the Transfers page would.
  await api(page, url, "POST", "/api/transfers/auto", {});

  // Monthly caps, so Reports has a budget-versus-actual table.
  for (const [categoryPath, monthlyCents] of [
    ["Expenses:Food", 15_000],
    ["Expenses:Restaurants", 1_000],
    ["Expenses:Transport", 4_000],
    ["Expenses:Recreation", 2_500],
  ] as const) {
    await api(page, url, "PUT", "/api/context", { categoryPath, monthlyCents });
  }

  await api(page, url, "PATCH", "/api/espending", {
    scope: "person",
    person: "Demo Person",
    taxableIncomeCents: 1_800_000,
  });
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  // Charts animate in; let them finish.
  await page.waitForTimeout(900);
}

async function shoot(page: Page, dir: string, name: string): Promise<string> {
  await settle(page);
  const file = join(dir, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

export async function newContext(browser: Browser, url: string, theme: "dark" | "light"): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, colorScheme: theme });
  const host = new URL(url).hostname;
  await context.addCookies([
    { name: "pennyloom-theme", value: theme, domain: host, path: "/" },
    { name: "pennyloom-locale", value: "en", domain: host, path: "/" },
  ]);
  return context;
}

/** Uploads the March statement through the import wizard, keeping a frame at each step. */
export async function importFlow(page: Page, url: string, dir: string, frames: string[] | null): Promise<void> {
  const frame = async (name: string) => {
    const file = await shoot(page, dir, name);
    frames?.push(file);
    return file;
  };
  await page.goto(`${url}/import`);
  await page.locator('input[type="file"]').setInputFiles({
    name: "example-checking-2026-03.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(marchStatement(), "utf8"),
  });
  if (frames) await frame("flow-01-upload");
  await page.getByRole("button", { name: "Analyze file" }).click();
  await page.locator("table").first().waitFor({ timeout: 30_000 });
  await frame("import-parser");
  await page.getByRole("button", { name: "Approve parser & import" }).click();
  await page.getByRole("button", { name: "Undo import" }).waitFor({ timeout: 30_000 });
  if (frames) await frame("flow-03-imported");
}

const ANALYTICS = "/analytics?from=2026-01-01&to=2026-03-31&gran=month&depth=group";

/** A screen: [path, file name, optional pixels to scroll down before the shot]. */
type Screen = readonly [string, string, number?];

/** README screens, in the dark theme. */
export const SCREENS: readonly Screen[] = [
  ["/", "dashboard"],
  [ANALYTICS, "analytics", 360],
  ["/review", "review"],
  ["/transactions", "transactions"],
  ["/rules", "rules"],
  ["/e-spending?year=2026", "e-spending"],
  ["/reports?month=2026-03", "reports", 380],
];

/** Screens repeated in the light theme. */
export const LIGHT_SCREENS: readonly Screen[] = [[ANALYTICS, "analytics-light", 360]];

/** The main flow for the GIF after the import: categorised by rules, then the report. */
const FLOW_AFTER_IMPORT: readonly Screen[] = [
  ["/transactions", "flow-04-categorised"],
  ["/reports?month=2026-03", "flow-05-report", 380],
];

async function shootAll(page: Page, url: string, dir: string, list: readonly Screen[]) {
  const files: string[] = [];
  for (const [path, name, scroll] of list) {
    await page.goto(`${url}${path}`);
    if (scroll) {
      await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
      await page.mouse.wheel(0, scroll);
      // Out of the charts, so no tooltip shows.
      await page.mouse.move(VIEWPORT.width - 4, 4);
    }
    files.push(await shoot(page, dir, name));
  }
  return files;
}

function toWebp(dir: string, outDir: string): string[] {
  mkdirSync(outDir, { recursive: true });
  const hasCwebp = spawnSync("cwebp", ["-version"]).status === 0;
  if (!hasCwebp) console.warn("cwebp not found: keeping PNGs (install libwebp for smaller files)");
  const written: string[] = [];
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".png") && !file.startsWith("flow-"))) {
    const source = join(dir, name);
    const target = join(outDir, hasCwebp ? name.replace(/\.png$/, ".webp") : name);
    if (hasCwebp) {
      const result = spawnSync("cwebp", ["-quiet", "-q", "82", "-m", "6", source, "-o", target]);
      if (result.status !== 0) throw new Error(`cwebp failed on ${name}`);
    } else {
      copyFileSync(source, target);
    }
    written.push(target);
  }
  return written;
}

/** Holds each frame for a moment and writes a palette-optimised GIF at 960 px wide. */
function toGif(frames: string[], target: string, seconds = 2): void {
  const list = join(tmpdir(), `pennyloom-frames-${process.pid}.txt`);
  const lines = frames.flatMap((file) => [`file '${file}'`, `duration ${seconds}`]);
  lines.push(`file '${frames[frames.length - 1]}'`);
  writeFileSync(list, `${lines.join("\n")}\n`);
  const filter =
    "fps=5,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none";
  const result = spawnSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-vf", filter, "-loop", "0", target],
    { stdio: "inherit" },
  );
  rmSync(list, { force: true });
  if (result.status !== 0) throw new Error("ffmpeg failed to write the GIF");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const server = options.url
    ? { url: options.url, stop: () => {}, setupCode: options.setupCode }
    : await startServer();
  const raw = mkdtempSync(join(tmpdir(), "pennyloom-png-"));
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  try {
    const dark = await newContext(browser, server.url, "dark");
    const page = await dark.newPage();
    await prepare(page, server.url, server.setupCode);
    const flow: string[] = [];
    await importFlow(page, server.url, raw, flow);
    flow.push(...(await shootAll(page, server.url, raw, FLOW_AFTER_IMPORT)));
    await shootAll(page, server.url, raw, SCREENS);

    // Same session in the light theme.
    const light = await newContext(browser, server.url, "light");
    const session = (await dark.cookies()).filter((cookie) => !cookie.name.startsWith("pennyloom-"));
    await light.addCookies(session);
    await shootAll(await light.newPage(), server.url, raw, LIGHT_SCREENS);
    await light.close();
    await dark.close();

    const written = toWebp(raw, resolve(options.out, "screenshots"));
    if (options.gif) {
      const gif = resolve(options.out, "main-flow.gif");
      toGif(flow, gif);
      written.push(gif);
    }
    for (const file of written) console.log(`${file}  ${Math.round(statSync(file).size / 1024)} KB`);
  } finally {
    await browser.close();
    server.stop();
    rmSync(raw, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
