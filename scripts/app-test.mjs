// Loads a build in the installed, unmodified T3 Code app and uses the split view.
// The app runs as a second copy with its own empty home, so it never touches real threads.
// Usage: node app-test.mjs <T3 Code.app> <frontend folder> <source checkout> <output folder>
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const [appFolder, frontend, source, output] = process.argv.slice(2);
const binary = path.join(appFolder, "Contents/MacOS", path.basename(appFolder, ".app"));
const scripts = path.join(source, "scripts");
const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "quadrant-app-")));
const home = path.join(work, "home");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The scenario harness makes real threads with a free replayed agent; this copies them out.
const seedFile = path.join(scripts, "scenarios/zz-quadrant-seed.e2e.ts");
fs.writeFileSync(
  seedFile,
  fs
    .readFileSync(path.join(import.meta.dirname, "seed.e2e.ts.txt"), "utf8")
    .replace("__OUT__", JSON.stringify(work)),
);
try {
  const seeded = spawnSync("e2e", ["run", "--target", "web", "--retries", "0", "scenarios/zz-quadrant-seed.e2e.ts"], {
    cwd: scripts,
    env: { ...process.env, E2E_TELEMETRY_DISABLED: "1" },
    stdio: "inherit",
    timeout: 120_000,
  });
  assert.equal(seeded.status, 0, "could not make the sample threads");
} finally {
  fs.rmSync(seedFile, { force: true });
}
const seed = JSON.parse(fs.readFileSync(path.join(work, "seed.json"), "utf8"));
for (const name of ["alpha", "beta"]) {
  if (!fs.existsSync(seed[name])) fs.cpSync(path.join(work, name), seed[name], { recursive: true });
}
fs.mkdirSync(path.join(home, "Library/Application Support"), { recursive: true });
fs.writeFileSync(
  path.join(home, ".t3/userdata/desktop-settings.json"),
  JSON.stringify({
    customFrontend: { directory: fs.realpathSync(frontend) },
    mainWindowBounds: { x: 0, y: 0, width: 1440, height: 800 },
  }),
);

const port = await new Promise((resolve) => {
  const server = net.createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const web = createRequire(fs.realpathSync(path.join(scripts, "node_modules/@e2e-dev/web/package.json")));
const { chromium } = web("playwright-core");
const app = spawn(binary, [`--remote-debugging-port=${port}`, "--use-mock-keychain"], {
  env: {
    PATH: process.env.PATH,
    TMPDIR: process.env.TMPDIR,
    USER: process.env.USER,
    SHELL: "/bin/sh",
    HOME: home,
    T3CODE_HOME: path.join(home, ".t3"),
    T3CODE_DISABLE_AUTO_UPDATE: "1",
    T3CODE_TELEMETRY_ENABLED: "false",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let appLog = "";
for (const stream of [app.stdout, app.stderr]) stream.on("data", (data) => (appLog += data));
const deadline = setTimeout(() => app.kill("SIGKILL"), 100_000);
process.on("SIGTERM", () => {
  app.kill("SIGKILL");
  process.exit(1);
});

async function until(label, read, timeout = 15_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${label}`);
    await wait(150);
  }
}

let page;
try {
  const browser = await until("the app opening", () => chromium.connectOverCDP(`http://127.0.0.1:${port}`), 40_000);
  page = await until("the window loading", async () =>
    browser.contexts()[0].pages().find((candidate) => candidate.url().startsWith("t3code://")), 20_000);
  page.setDefaultTimeout(10_000);
  // Four panes need more room than the screen of GitHub's Macs has, which also limits the window.
  const [width, height] = [1440, 800];
  if (await page.evaluate(([w, h]) => innerWidth < w || innerHeight < h, [width - 40, height - 60])) {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await until("the page getting its size", () => page.evaluate((w) => innerWidth === w, width));
    console.log(`the screen is small, so the page is laid out at ${width} x ${height}`);
  }
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const row = (title) => page.locator(`[data-sidebar-row$=":${seed.ids[title]}"]`);
  const paneSelector = (title) => `[data-split-pane$=":${seed.ids[title]}"]`;
  const pane = (title) => page.locator(paneSelector(title));
  const count = () => page.locator("[data-split-pane]").count();
  const active = () => page.locator('[data-split-pane-header="active"]').textContent();
  const expectPanes = (expected, label) => until(`${label}: ${expected} panes`, async () => (await count()) === expected);
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y + 8, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
  };
  const inside = async (locator, fx, fy) => {
    const box = await locator.boundingBox();
    return { x: box.x + box.width * fx, y: box.y + box.height * fy };
  };
  const done = (label) => console.log(`ok: ${label}`);

  const cannotRead = /IncompatibleDatabaseError/;
  await until("the threads loading", async () => cannotRead.test(appLog) || row("Alpha one").isVisible(), 20_000);
  assert.doesNotMatch(appLog, cannotRead, "another version made the sample data, so the app cannot read it");
  await row("Alpha one").click();
  await pane("Alpha one").waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.outerHTML.includes("data-split-pane")),
    true,
    "the app did not load the split view",
  );

  for (const [title, onto, fx, fy] of [
    ["Alpha two", "Alpha one", 0.93, 0.4],
    ["Beta three", "Alpha two", 0.5, 0.12],
    ["Beta four", "Alpha one", 0.5, 0.12],
  ]) {
    await drag(await inside(row(title), 0.3, 0.5), await inside(pane(onto), fx, fy));
    await pane(title).waitFor();
  }
  await expectPanes(4, "dragging from the sidebar");
  assert.equal(await page.locator("[data-split-row]").count(), 4, "the sidebar group lists the split");
  await wait(800);
  await page.screenshot({ path: path.join(output, "app-grid.png") });
  done("four threads tile by dragging");

  const before = await pane("Beta three").boundingBox();
  const lower = await pane("Alpha two").boundingBox();
  await drag(
    await inside(page.locator('[data-split-divider="column"][data-split-divider-part="0"]'), 0.5, 0.4),
    { x: before.x - 120, y: before.y + 120 },
  );
  await until("the top row resizing", async () => (await pane("Beta three").boundingBox()).width > before.width + 80);
  assert.equal(Math.round((await pane("Alpha two").boundingBox()).width), Math.round(lower.width), "the bottom row kept its size");
  done("one row resizes on its own");

  const spot = await pane("Beta four").boundingBox();
  await drag(
    await inside(pane("Beta three").locator("[data-split-pane-header] > :first-child"), 0.1, 0.5),
    await inside(pane("Beta four"), 0.5, 0.5),
  );
  await until("the panes trading places", async () => Math.abs((await pane("Beta three").boundingBox()).x - spot.x) < 3);
  done("a pane moves by its header");

  await pane("Beta three").locator('[aria-label="Open terminal"]').click();
  await page.locator("[data-thread-terminal-drawer]").first().waitFor();
  assert.match(await active(), /Beta three/, "the terminal belongs to the pane that opened it");
  await page.locator('[aria-label="Toggle terminal drawer"]').first().click();
  await expectPanes(4, "closing the terminal");
  done("the terminal follows the pane");

  await pane("Beta three").locator('[data-workspace-area="composer"] [contenteditable="true"]').first().click();
  await page.keyboard.press("Meta+Alt+KeyZ");
  await expectPanes(1, "zooming");
  await page.keyboard.press("Meta+Alt+KeyZ");
  await expectPanes(4, "leaving zoom");
  done("zoom and back");

  await pane("Alpha one").locator('[data-workspace-area="composer"] [contenteditable="true"]').first().click();
  await page.keyboard.press("Meta+Backslash");
  await expectPanes(3, "closing a pane");
  await page.keyboard.press("Meta+n");
  await wait(700);
  await page.keyboard.press("Meta+1");
  await until("a new thread in the split", async () => /New thread/.test(await active()));
  await expectPanes(4, "a new thread");
  done("shortcuts and a new thread");

  await page.reload();
  await expectPanes(4, "reloading");
  await until("the messages loading", async () => (await page.locator('[data-split-pane] [contenteditable="true"]').count()) >= 3);
  await wait(800);
  await page.screenshot({ path: path.join(output, "app-after-reload.png") });
  assert.deepEqual(errors, [], "the page reported errors");
  done("the layout survives a reload, with no page errors");
} catch (error) {
  await page?.screenshot({ path: path.join(output, "app-failure.png") }).catch(() => {});
  console.log(`FAILED: ${error.message}\n\nApp log:\n${appLog.slice(-2000)}`);
  process.exitCode = 1;
} finally {
  clearTimeout(deadline);
  const exited = new Promise((resolve) => app.once("exit", resolve));
  if (app.exitCode === null && app.signalCode === null) {
    app.kill("SIGTERM");
    await Promise.race([exited, wait(8000)]);
    if (app.exitCode === null && app.signalCode === null) app.kill("SIGKILL");
  }
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(process.exitCode ?? 0);
}
