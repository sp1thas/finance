/**
 * The two-minute demo video (#36): a scripted Playwright run over a fresh, throwaway Pennyloom
 * with the synthetic demo data, recorded at 1440x900 with on-screen captions (no audio needed).
 *
 *   npx playwright install chromium ffmpeg   # once
 *   npm run build
 *   npm run demo-video -- [--out docs/assets]
 *
 * The story: a statement from a bank Pennyloom has never seen is uploaded, a model writes its
 * parser (after showing what the call costs), the preview is checked, the import runs without
 * the model, approved rules categorise most rows, the model suggests the rest, the owner accepts
 * them, the categorised CSV is exported and the monthly report updates.
 *
 * The model is a replay (`scripts/demo-replay.ts`, answers in fixtures/demo-video/): a local
 * OpenAI-compatible endpoint that returns recorded answers with fixed token counts and costs, so
 * the run is reproducible, needs no API key and spends nothing. The video says so on screen.
 *
 * Output: `<out>/demo.mp4` (H.264, the full video) and `<out>/demo-teaser.gif` (a short, sped-up
 * loop for the README and the site). Needs `ffmpeg`. Shot list and re-render notes: docs/demo.md.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright";
import { DEMO_STATEMENT, demoStatement, startReplay, loadReplay } from "./demo-replay";
import { VIEWPORT, api, newContext, prepare, startServer } from "./screenshots";

const REPLAY_NOTE = "Synthetic data · model answers replayed from a recording, at no cost";

/** Pauses, in milliseconds. One knob to make the whole video slower or faster. */
const PACE = Number(process.env.DEMO_PACE ?? "1");
const hold = (page: Page, ms: number) => page.waitForTimeout(ms * PACE);

/** Draws (or replaces) the caption bar and the replay note; survives client-side navigation. */
async function drawCaption(page: Page, text: string): Promise<void> {
  await page.evaluate(
    ({ text, note }) => {
      const id = "pennyloom-demo-caption";
      let bar = document.getElementById(id);
      if (!bar) {
        bar = document.createElement("div");
        bar.id = id;
        bar.setAttribute("aria-hidden", "true");
        Object.assign(bar.style, {
          position: "fixed",
          left: "50%",
          bottom: "28px",
          transform: "translateX(-50%)",
          maxWidth: "1100px",
          padding: "14px 26px",
          borderRadius: "14px",
          background: "rgba(10, 12, 16, 0.88)",
          color: "#f5f7fa",
          font: "500 22px/1.4 system-ui, -apple-system, Segoe UI, sans-serif",
          textAlign: "center",
          boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
          zIndex: "2147483647",
          pointerEvents: "none",
          transition: "opacity 200ms",
        });
        document.body.appendChild(bar);
        const tag = document.createElement("div");
        tag.id = `${id}-note`;
        tag.textContent = note;
        Object.assign(tag.style, {
          position: "fixed",
          top: "12px",
          right: "14px",
          padding: "5px 12px",
          borderRadius: "999px",
          background: "rgba(10, 12, 16, 0.78)",
          color: "#cfd6df",
          font: "500 13px/1.3 system-ui, -apple-system, Segoe UI, sans-serif",
          zIndex: "2147483647",
          pointerEvents: "none",
        });
        document.body.appendChild(tag);
      }
      bar.textContent = text;
      bar.style.display = text ? "block" : "none";
    },
    { text, note: REPLAY_NOTE },
  );
}

function captions(page: Page) {
  let current = "";
  // A full page load drops the overlay; draw it again.
  page.on("load", () => {
    void drawCaption(page, current).catch(() => {});
  });
  return async (text: string) => {
    current = text;
    await drawCaption(page, text);
  };
}

/** A full-screen card (title, end, the downloaded CSV) drawn over the current page. */
async function card(page: Page, html: string): Promise<void> {
  await page.evaluate((inner) => {
    const id = "pennyloom-demo-card";
    document.getElementById(id)?.remove();
    const el = document.createElement("div");
    el.id = id;
    el.innerHTML = inner;
    Object.assign(el.style, {
      position: "fixed",
      inset: "0",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: "18px",
      background: "#0d1015",
      color: "#f5f7fa",
      font: "400 22px/1.5 system-ui, -apple-system, Segoe UI, sans-serif",
      textAlign: "center",
      zIndex: "2147483646",
    });
    document.body.appendChild(el);
  }, html);
}

async function clearCard(page: Page): Promise<void> {
  await page.evaluate(() => document.getElementById("pennyloom-demo-card")?.remove());
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Types like a person, so the viewer can follow. */
async function typeSlowly(page: Page, label: string, text: string) {
  const field = page.getByLabel(label, { exact: true }).first();
  await field.click();
  await field.fill("");
  await field.pressSequentially(text, { delay: 55 * PACE });
}

/** Scrolls a target to the top of the screen, smoothly, clear of the caption bar. */
async function scrollTo(page: Page, text: string) {
  await page.getByText(text, { exact: false }).first().evaluate((element) =>
    element.scrollIntoView({ behavior: "smooth", block: "start" }),
  );
  await hold(page, 900);
}

async function record(page: Page, url: string, downloads: string): Promise<void> {
  const caption = captions(page);
  const replay = loadReplay();

  // 1. Title.
  await page.goto(`${url}/`);
  await page.waitForLoadState("networkidle");
  await card(
    page,
    `<div style="font:700 56px/1.1 system-ui,sans-serif;letter-spacing:-0.02em">Pennyloom</div>
     <div style="font-size:28px;color:#cfd6df">Bank statement in, one categorised CSV out. On your own machine.</div>
     <div style="font-size:18px;color:#8b95a3;margin-top:24px">${REPLAY_NOTE}.<br/>Everything else is the real app.</div>`,
  );
  await hold(page, 5000);
  await clearCard(page);

  // 2. The starting point.
  await caption("A fresh install with the synthetic demo data and four rules the owner approved.");
  await hold(page, 4500);

  // 3. A new bank.
  await page.goto(`${url}/import`);
  await caption("Here is a statement from a bank Pennyloom has never seen.");
  await card(
    page,
    `<div style="font-size:18px;color:#8b95a3">${DEMO_STATEMENT}</div>
     <pre style="text-align:left;font:15px/1.55 ui-monospace,Menlo,monospace;background:#151a21;border:1px solid #273040;border-radius:12px;padding:20px 26px;margin:0;color:#dfe6ee">${escapeHtml(
       demoStatement().split("\n").slice(0, 9).join("\n"),
     )}\n…</pre>
     <div style="font-size:20px;color:#cfd6df;max-width:900px">A title line, an account line, semicolons, DD.MM.YYYY dates, comma decimals, money out and in as separate columns.</div>`,
  );
  await hold(page, 6500);
  await clearCard(page);

  await caption("Create the account and upload the CSV.");
  await page.getByRole("button", { name: "+ New account" }).click();
  await typeSlowly(page, "Organisation", "Example Credit Union");
  await typeSlowly(page, "Person", "Demo Person");
  await typeSlowly(page, "Account type", "checking");
  await hold(page, 400);
  await page.locator('input[type="file"]').setInputFiles({
    name: DEMO_STATEMENT,
    mimeType: "text/csv",
    buffer: Buffer.from(demoStatement(), "utf8"),
  });
  await hold(page, 1500);
  await page.getByRole("button", { name: "Analyze file" }).click();
  await page.getByRole("button", { name: "Refine with AI" }).waitFor({ timeout: 30_000 });
  await caption("The built-in heuristics cannot read this layout, so the preview is blocked.");
  await hold(page, 4500);

  // 4. The model writes the parser, after showing the cost.
  await caption("Ask a model to write the parser. First, Pennyloom shows exactly what the call will send and cost.");
  await page.getByRole("button", { name: "Refine with AI" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await hold(page, 6500);
  await caption("Endpoint, model, tokens, the most it can cost, and this month's spend against the cap.");
  await hold(page, 4000);
  await dialog.getByRole("button", { name: "Write the parser" }).click();
  await page.getByText(`Written by ${replay.model}`, { exact: false }).first().waitFor({ timeout: 30_000 });
  await caption("The model wrote a parser: a prose description you can edit, plus a JSON spec.");
  await hold(page, 4500);
  await caption("The preview reads all 15 rows: dates, signs and comma decimals are right.");
  await hold(page, 5000);

  // 5. Import: deterministic, no model in the loop.
  await page.getByRole("button", { name: "Approve parser & import" }).click();
  await page.getByRole("button", { name: "Undo import" }).waitFor({ timeout: 30_000 });
  await caption("Approve and import. The stored spec runs without a model, and approved rules categorise most rows for free.");
  await hold(page, 6500);

  // 6. Review: the model suggests the rest.
  await page.goto(`${url}/export`);
  const accountId = await page
    .locator("select[name=accountId] option", { hasText: "Example Credit Union" })
    .first()
    .getAttribute("value");
  if (!accountId) throw new Error("The new account is missing");
  await page.goto(`${url}/review?account=${encodeURIComponent(accountId)}`);
  await caption("Rows no rule covered wait for review.");
  await hold(page, 4000);
  await page.getByRole("button", { name: "Suggest 25" }).click();
  await dialog.waitFor();
  await caption("The model suggests categories for the rest, from the fixed category tree. Cost first, again.");
  await hold(page, 5500);
  await dialog.getByRole("button", { name: "Suggest categories" }).click();
  await page.getByText("suggested by", { exact: false }).first().waitFor({ timeout: 30_000 });
  await caption("Each suggestion comes with a reason and a confidence. Nothing is accepted until the owner says so.");
  await hold(page, 5000);

  // One accept per row the model saw (five here); stop when the queue is empty.
  for (let i = 0; i < 10; i += 1) {
    const accept = page.getByRole("button", { name: /Accept suggestion|Approve/ }).first();
    if (!(await accept.isVisible().catch(() => false))) break;
    if (i === 0) await caption("Accept, one by one.");
    await hold(page, 1200);
    await accept.click();
    await hold(page, 1100);
  }
  await hold(page, 1500);

  // 7. What it cost.
  const spent = replay.parser.usage.cost + replay.categorize.usage.cost;
  await caption(`Every call is logged with tokens and cost: $${spent.toFixed(4)} for this whole statement (replayed).`);
  await page.goto(`${url}/settings`);
  await scrollTo(page, "Model usage and spend cap");
  await hold(page, 6000);

  // 8. One CSV out.
  await page.goto(`${url}/export?accountId=${encodeURIComponent(accountId)}`);
  await caption("One CSV out: stable ids, the bank's text verbatim, and the category of every row.");
  await hold(page, 4500);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download CSV" }).click(),
  ]);
  const file = join(downloads, download.suggestedFilename());
  await download.saveAs(file);
  const lines = readFileSync(file, "utf8").trim().split(/\r?\n/);
  const header = lines[0].split(",");
  const keep = ["date", "description_raw", "amount", "category_path", "status"].map((name) => header.indexOf(name)).filter((index) => index >= 0);
  const rows = lines.slice(0, 11).map((line) =>
    line
      .split(",")
      .filter((_, index) => keep.length === 0 || keep.includes(index))
      .map((cell) => `<td style="padding:4px 14px;border-bottom:1px solid #222a35">${escapeHtml(cell)}</td>`)
      .join(""),
  );
  await card(
    page,
    `<div style="font-size:18px;color:#8b95a3">${escapeHtml(download.suggestedFilename())}: ${lines.length - 1} rows, ${header.length} columns (a few shown)</div>
     <table style="border-collapse:collapse;font:14px/1.4 ui-monospace,Menlo,monospace;text-align:left;color:#dfe6ee;background:#151a21;border:1px solid #273040;border-radius:12px">${rows
       .map((row) => `<tr>${row}</tr>`)
       .join("")}</table>`,
  );
  await caption("The downloaded file, ready for any spreadsheet.");
  await hold(page, 6500);
  await clearCard(page);

  // 9. The report.
  await page.goto(`${url}/reports?month=2026-03`);
  await page.waitForLoadState("networkidle");
  await caption("And the monthly report now includes the new account.");
  await hold(page, 3500);
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
  await page.mouse.wheel(0, 380);
  await page.mouse.move(VIEWPORT.width - 4, 4);
  await hold(page, 4000);

  // 10. End.
  await caption("");
  await card(
    page,
    `<div style="font:700 44px/1.1 system-ui,sans-serif">Pennyloom</div>
     <div style="font-size:24px;color:#cfd6df">A model writes each bank's parser once. Your rules run first. You approve everything.</div>
     <div style="font-size:20px;color:#8b95a3;margin-top:18px">github.com/sp1thas/pennyloom · AGPL-3.0</div>`,
  );
  await hold(page, 4500);
}

function ffmpeg(args: string[]): void {
  const result = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${args.join(" ")}`);
}

function duration(file: string): number {
  const result = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(result.stdout.toString().trim());
}

async function main() {
  const outIndex = process.argv.indexOf("--out");
  const out = resolve(outIndex > 0 ? process.argv[outIndex + 1] : "docs/assets");
  const work = mkdtempSync(join(tmpdir(), "pennyloom-video-"));
  const replay = await startReplay();
  const server = await startServer({ LLM_BASE_URL: replay.baseUrl });
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  try {
    // Setup happens off camera, in its own context.
    const setup = await newContext(browser, server.url, "dark");
    const setupPage = await setup.newPage();
    await prepare(setupPage, server.url, server.setupCode);
    const model = loadReplay().model;
    await api(setupPage, server.url, "PATCH", "/api/settings", {
      models: { parser: model, categorize: model, rule: model },
      monthlySpendCapUsd: 5,
    });
    const session = (await setup.cookies()).filter((cookie) => !cookie.name.startsWith("pennyloom-"));
    await setup.close();

    const videoDir = join(work, "video");
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
      colorScheme: "dark",
      acceptDownloads: true,
      // The captions and cards are drawn into the page; the app's CSP would refuse their inline styles.
      bypassCSP: true,
      recordVideo: { dir: videoDir, size: VIEWPORT },
    });
    const host = new URL(server.url).hostname;
    await context.addCookies([
      ...session,
      { name: "pennyloom-theme", value: "dark", domain: host, path: "/" },
      { name: "pennyloom-locale", value: "en", domain: host, path: "/" },
    ]);
    const page = await context.newPage();
    // Start on a dark page, not a white flash.
    await page.setContent('<body style="background:#0d1015"></body>');
    await record(page, server.url, work);
    await context.close();

    const raw = readdirSync(videoDir).find((name) => name.endsWith(".webm"));
    if (!raw) throw new Error("Playwright wrote no video");
    const source = join(videoDir, raw);
    mkdirSync(out, { recursive: true });

    // The full video: H.264, yuv420p for every player, faststart for streaming.
    const mp4 = join(out, "demo.mp4");
    ffmpeg([
      "-i", source,
      "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-pix_fmt", "yuv420p", "-r", "25",
      "-movflags", "+faststart", "-an", mp4,
    ]);

    // The teaser: the import and review part, twice as fast, as a small looping GIF.
    const gif = join(out, "demo-teaser.gif");
    const filter =
      "setpts=0.5*PTS,fps=6,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none";
    ffmpeg(["-ss", "22", "-t", "56", "-i", mp4, "-vf", filter, "-loop", "0", gif]);

    console.log(`model calls replayed: ${replay.calls.length}`);
    for (const file of [mp4, gif]) {
      console.log(`${file}  ${(statSync(file).size / 1024 / 1024).toFixed(2)} MB  ${duration(file).toFixed(1)} s`);
    }
  } finally {
    await browser.close();
    server.stop();
    replay.close();
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
