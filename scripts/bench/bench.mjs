#!/usr/bin/env node
// Compares T3 Code's own interface with Quadrant while four agents work, in the installed app.
//   node scripts/bench/bench.mjs <T3 Code.app> <version> [--rounds 3] [--seconds 15] [--flicker]
// The agents are T3 Code's free replay agent, so no model is called. The app runs as a second copy
// with its own empty home. --flicker logs what disappears in each pane instead of measuring.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { history, longStream } from "./workload.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: { rounds: { type: "string", default: "3" }, seconds: { type: "string", default: "15" }, flicker: { type: "boolean" }, profile: { type: "boolean" }, frontend: { type: "string" }, name: { type: "string", default: "bench" }, bounds: { type: "string", default: '{"x":0,"y":0,"width":1600,"height":950}' } },
});
const [appFolder, version] = positionals;
const SECONDS = Number(flags.seconds);
const IDLE_SECONDS = 5;
const binary = path.join(appFolder, "Contents/MacOS", path.basename(appFolder, ".app"));
const source = path.join(ROOT, "work", version);
const scripts = path.join(source, "scripts");
const frontend = flags.frontend ?? path.join(source, "apps/web/dist");
const recording = path.join(source, "apps/server/scripts/dev-replay/bench_heavy_transcript.ndjson");
const TITLES = ["Alpha one", "Alpha two", "Beta three", "Beta four"];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "quadrant-bench-")));
const { chromium } = createRequire(fs.realpathSync(path.join(scripts, "node_modules/@e2e-dev/web/package.json")))("playwright-core");

async function until(label, read, timeout = 20_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await read().catch(() => undefined);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${label}`);
    await wait(150);
  }
}

/** Four threads with some history, made by T3 Code's own test harness and kept for the next run. */
function seed() {
  const kept = path.join(os.tmpdir(), "quadrant-bench-threads", version);
  if (!fs.existsSync(path.join(kept, "seed.json"))) {
    makeThreads();
    fs.cpSync(work, kept, { recursive: true });
  } else fs.cpSync(kept, work, { recursive: true });
  const seeded = JSON.parse(fs.readFileSync(path.join(work, "seed.json"), "utf8"));
  for (const name of ["alpha", "beta"]) {
    if (!fs.existsSync(seeded[name])) fs.cpSync(path.join(work, name), seeded[name], { recursive: true });
  }
  return seeded;
}

function makeThreads() {
  const file = path.join(scripts, "scenarios/zz-quadrant-seed.e2e.ts");
  const text = fs
    .readFileSync(path.join(ROOT, "scripts/seed.e2e.ts.txt"), "utf8")
    .replace("__OUT__", JSON.stringify(work))
    .replace("messages: [title]", 'messages: ["Start", "Go on", "And the rest"], model: "bench-heavy"');
  fs.writeFileSync(file, text);
  try {
    const bin = [path.join(scripts, "node_modules/.bin"), path.join(source, "node_modules/.bin"), process.env.PATH].join(path.delimiter);
    const run = spawnSync("e2e", ["run", "--target", "web", "--retries", "0", "scenarios/zz-quadrant-seed.e2e.ts"], {
      cwd: scripts,
      env: { ...process.env, PATH: bin, E2E_TELEMETRY_DISABLED: "1", T3_DEV_REPLAY_MAX_DELAY_MS: "5", T3_SCENARIO_INHERIT_ENV: "T3_DEV_REPLAY_MAX_DELAY_MS" },
      encoding: "utf8",
      timeout: 200_000,
    });
    if (run.status !== 0) throw new Error(`could not make the sample threads\n${run.stdout}\n${run.stderr}`);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** CPU seconds used so far by each part of one running app. */
function cpuTimes(root) {
  const rows = spawnSync("ps", ["-Ao", "pid=,ppid=,time=,command="], { encoding: "utf8", maxBuffer: 1 << 28 }).stdout
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+([\d:.]+)\s+(.*)$/.exec(line))
    .filter(Boolean)
    .map(([, pid, ppid, time, command]) => ({ pid: Number(pid), ppid: Number(ppid), command, seconds: time.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) }));
  const family = new Set([root]);
  for (let size = 0; size !== family.size; ) {
    size = family.size;
    for (const row of rows) if (family.has(row.ppid)) family.add(row.pid);
  }
  const parts = { window: 0, graphics: 0, server: 0, main: 0, agents: 0 };
  const pids = { window: [], graphics: [], server: [], main: [], agents: [] };
  for (const row of rows.filter((candidate) => family.has(candidate.pid))) {
    const part = row.pid === root ? "main" : /--type=renderer/.test(row.command) ? "window" : /--type=gpu-process/.test(row.command) ? "graphics" : /dev-replay-agent/.test(row.command) ? "agents" : /--type=/.test(row.command) ? "main" : "server";
    parts[part] += row.seconds;
    pids[part].push(row.pid);
  }
  return { parts, pids };
}

/** Memory as Activity Monitor counts it, in MB. */
function memory(pids) {
  if (pids.length === 0) return 0;
  const out = spawnSync("footprint", pids.flatMap((pid) => ["-p", String(pid)]), { encoding: "utf8" }).stdout;
  const unit = { B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 };
  return [...out.matchAll(/\[\d+\][^\n]*Footprint:\s*([\d.]+)\s*(B|KB|MB|GB)/g)].reduce((sum, [, size, name]) => sum + Number(size) * unit[name], 0);
}

// Runs in the page: how long input waits for the next picture, and how long the page is blocked.
// It never asks for frames: a page that is asked for every frame draws every frame, at a cost.
const startProbe = () => {
  if (window.benchProbe) return Object.assign(window.benchProbe, { long: [], input: [] }) && undefined;
  const probe = (window.benchProbe = { long: [], input: [] });
  new PerformanceObserver((list) => probe.long.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: "longtask" });
  new PerformanceObserver((list) => probe.input.push(...list.getEntries().filter((entry) => entry.name === "keydown").map((entry) => entry.duration))).observe({ type: "event", durationThreshold: 16 });
};

// Runs in the page: logs every frame where a pane's chat is replaced, empty, hidden or loading.
const startFlickerLog = () => {
  const log = (window.flickerLog = []);
  const began = performance.now();
  const last = new Map();
  let ids = 0;
  const known = new WeakMap();
  const sample = () => {
    const seen = new Set();
    for (const pane of document.querySelectorAll("[data-split-pane]")) {
      const key = pane.dataset.splitPane;
      seen.add(key);
      const name = pane.querySelector("[data-split-pane-header]")?.textContent?.slice(-12) ?? key.slice(-6);
      const canvas = pane.querySelector("[data-chat-canvas]");
      if (canvas && !known.has(canvas)) known.set(canvas, ++ids);
      const rows = [...pane.querySelectorAll("[data-timeline-row-id]")];
      const box = pane.getBoundingClientRect();
      const shown = rows.filter((row) => {
        const rect = row.getBoundingClientRect();
        return rect.height > 0 && rect.bottom > box.top + 32 && rect.top < box.bottom && row.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      }).length;
      const state = [
        canvas ? `chat#${known.get(canvas)}` : "NO CHAT",
        shown === 0 ? (rows.length > 0 ? "ROWS OUT OF VIEW" : "NO ROWS") : "",
        pane.querySelector("[data-timeline-loading]") ? "LOADING" : "",
        pane.querySelector("[data-split-picture]") ? "(picture held)" : "",
      ].filter(Boolean).join(" ");
      if (last.get(key) !== state) log.push(`${String(Math.round(performance.now() - began)).padStart(6)}ms  ${name}: ${state}`);
      last.set(key, state);
    }
    for (const key of last.keys()) {
      if (seen.has(key)) continue;
      log.push(`${String(Math.round(performance.now() - began)).padStart(6)}ms  ${key.slice(-6)}: PANE GONE`);
      last.delete(key);
    }
    requestAnimationFrame(sample);
  };
  sample();
};

async function launch(seeded, setup, play) {
  const home = fs.mkdtempSync(path.join(work, "run-"));
  fs.cpSync(path.join(work, "home"), home, { recursive: true });
  fs.mkdirSync(path.join(home, "Library/Application Support"), { recursive: true });
  fs.writeFileSync(
    path.join(home, ".t3/userdata/desktop-settings.json"),
    JSON.stringify({
      ...(setup.custom && { customFrontend: { directory: fs.realpathSync(frontend) } }),
      mainWindowBounds: JSON.parse(flags.bounds),
    }),
  );
  const port = await new Promise((resolve) => {
    const server = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
  // Without these a window behind another one stops drawing, and there would be nothing to measure.
  const visible = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-features=CalculateNativeWinOcclusion"];
  const app = spawn(binary, [`--remote-debugging-port=${port}`, "--use-mock-keychain", ...visible], {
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
  for (const stream of [app.stdout, app.stderr]) stream.on("data", (data) => (appLog = (appLog + data).slice(-20_000)));
  const exited = new Promise((resolve) => app.once("exit", resolve));
  let page;
  try {
    const browser = await until("the app opening", () => chromium.connectOverCDP(`http://127.0.0.1:${port}`), 60_000);
    page = await until("the window loading", async () => browser.contexts()[0].pages().find((candidate) => candidate.url().startsWith("t3code://")), 40_000);
    page.setDefaultTimeout(20_000);
    const row = (title) => page.locator(`[data-sidebar-row$=":${seeded.ids[title]}"]`).last();
    await row("Alpha one").waitFor({ timeout: 40_000 });
    await row("Alpha one").click();
    await page.locator("[data-timeline-row-id]").first().waitFor();
    const isQuadrant = await page.evaluate(() => document.querySelector("[data-thread-split-main]") !== null);
    if (isQuadrant !== setup.custom) throw new Error(`the wrong interface loaded (Quadrant: ${isQuadrant})`);
    await play({ app, page, row, seeded, setup });
  } catch (error) {
    await page?.screenshot({ path: path.join(ROOT, "out", "bench-failure.png") }).catch(() => {});
    throw new Error(`${setup.name}: ${error.message}\n${appLog.slice(-1500)}`);
  } finally {
    if (app.exitCode === null && app.signalCode === null) {
      app.kill("SIGTERM");
      await Promise.race([exited, wait(8000)]);
      if (app.exitCode === null && app.signalCode === null) app.kill("SIGKILL");
    }
    await wait(500);
  }
}

const composerIn = (scope) => scope.locator('[data-workspace-area="composer"] [contenteditable="true"]').first();
const paneOf = ({ page, seeded }, title) => page.locator(`[data-split-pane$=":${seeded.ids[title]}"]`);

async function tile(stage) {
  const { page, row } = stage;
  const at = async (locator, fx, fy) => {
    const box = await locator.boundingBox();
    return [box.x + box.width * fx, box.y + box.height * fy];
  };
  for (const [title, onto, fx, fy] of [["Alpha two", "Alpha one", 0.93, 0.4], ["Beta three", "Alpha two", 0.5, 0.12], ["Beta four", "Alpha one", 0.5, 0.12]]) {
    const [x, y] = await at(row(title), 0.3, 0.5);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 10, y + 8, { steps: 3 });
    await page.mouse.move(...(await at(paneOf(stage, onto), fx, fy)), { steps: 12 });
    await page.mouse.up();
    await paneOf(stage, title).waitFor();
  }
  await until("four panes", async () => (await page.locator("[data-split-pane]").count()) === 4);
}

async function startAgents(stage) {
  const { page, row, setup } = stage;
  // The thread that stays open goes last: the sidebar folds away the ones already working.
  for (const title of TITLES.toReversed()) {
    if (setup.panes === 1) {
      await row(title).click();
      await wait(700);
    }
    await composerIn(setup.panes === 1 ? page : paneOf(stage, title)).click();
    await page.keyboard.type("Keep going");
    await page.keyboard.press("Enter");
    await wait(400);
  }
}

async function measure(stage, seconds, typing) {
  const { app, page } = stage;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const pageTimes = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));
  await page.evaluate(startProbe);
  const [cpuBefore, before, began] = [cpuTimes(app.pid), await pageTimes(), performance.now()];
  let keys = 0;
  if (typing) {
    await composerIn(stage.setup.panes === 1 ? page : paneOf(stage, "Alpha one")).click();
    while ((performance.now() - began) / 1000 < seconds) {
      await page.keyboard.press("KeyA");
      keys++;
      await wait(180);
    }
  } else await wait(seconds * 1000);
  const [cpuAfter, after, took] = [cpuTimes(app.pid), await pageTimes(), (performance.now() - began) / 1000];
  const probe = await page.evaluate(() => window.benchProbe);
  const percent = (part) => ((cpuAfter.parts[part] - cpuBefore.parts[part]) / took) * 100;
  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const result = {
    "CPU: window": percent("window"),
    "CPU: graphics": percent("graphics"),
    "CPU: server": percent("server"),
    "CPU: main": percent("main"),
    "Page: script %": ((after.ScriptDuration - before.ScriptDuration) / took) * 100,
    "Page: layout+style %": ((after.LayoutDuration + after.RecalcStyleDuration - before.LayoutDuration - before.RecalcStyleDuration) / took) * 100,
    "Long tasks ms/s": sum(probe.long) / took,
    "Memory: window MB": memory(cpuAfter.pids.window),
    "Memory: server MB": memory(cpuAfter.pids.server),
    "Agents running": cpuAfter.pids.agents.length,
  };
  result["CPU: total"] = result["CPU: window"] + result["CPU: graphics"] + result["CPU: server"] + result["CPU: main"];
  if (typing) {
    // The browser leaves out keys that showed within 16 ms.
    const quick = Array.from({ length: Math.max(0, keys - probe.input.length) }, () => 16);
    const input = [...quick, ...probe.input].sort((a, b) => a - b);
    result["Typing: median ms"] = input[Math.floor(input.length / 2)] ?? 0;
    result["Typing: p95 ms"] = input[Math.floor(input.length * 0.95)] ?? 0;
  }
  await cdp.detach();
  return result;
}

const SETUPS = [
  { name: "T3 Code's own", custom: false, panes: 1 },
  { name: "Quadrant, 1 pane", custom: true, panes: 1 },
  { name: "Quadrant, 4 panes", custom: true, panes: 4 },
];
const original = fs.readFileSync(recording);
const restore = () => fs.writeFileSync(recording, original);
process.on("exit", () => {
  restore();
  fs.rmSync(work, { recursive: true, force: true });
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(1));

fs.writeFileSync(recording, history());
console.log("Making four threads with some history…");
await quiet();
const seeded = seed();
fs.writeFileSync(recording, longStream());

if (flags.profile) {
  await launch(seeded, SETUPS[2], async (stage) => {
    const { app, page } = stage;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const counters = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));
    // No frame loop here: asking for every frame would make the page draw every frame.
    const look = async (label, seconds = 6) => {
      const [cpu, before, began] = [cpuTimes(app.pid), await counters(), performance.now()];
      await wait(seconds * 1000);
      const [cpuAfter, after, took] = [cpuTimes(app.pid), await counters(), (performance.now() - began) / 1000];
      const percent = (part) => (((cpuAfter.parts[part] - cpu.parts[part]) / took) * 100).toFixed(0).padStart(4);
      const share = (...names) => ((names.reduce((sum, name) => sum + after[name] - before[name], 0) / took) * 100).toFixed(1).padStart(5);
      const rate = (name) => ((after[name] - before[name]) / took).toFixed(0).padStart(4);
      console.log(`${label.padEnd(30)} window${percent("window")}%  graphics${percent("graphics")}%  server${percent("server")}%  | script ${share("ScriptDuration")}%  style ${share("RecalcStyleDuration")}%  layout ${share("LayoutDuration")}%  | per second: style${rate("RecalcStyleCount")}, layout${rate("LayoutCount")}`);
    };
    const styled = async (label, css) => {
      const tag = await page.addStyleTag({ content: css });
      await wait(500);
      await look(label);
      await tag.evaluate((element) => element.remove());
    };
    await tile(stage);
    await wait(3000);
    await look("four panes, nothing running");
    await startAgents(stage);
    await wait(4000);
    await look("four agents working");
    await styled("  no fade on new text", "[data-chat-canvas] .chat-markdown *{transition:none!important}");
    await styled("  no shine on working rows", ".live-activity-focus,.live-activity-focus-counter{animation:none!important}");
    await styled("  neither", "[data-chat-canvas] *{animation:none!important;transition:none!important}");
    await styled("  no edge masks", "*{mask-image:none!important;-webkit-mask-image:none!important}");
    await look("four agents working, again");
    await composerIn(paneOf(stage, "Alpha one")).click();
    await page.keyboard.press("Meta+Alt+KeyZ");
    await wait(1500);
    await look("zoomed to one pane");
  });
  process.exit(0);
}

if (flags.flicker) {
  await launch(seeded, SETUPS[2], async (stage) => {
    const { page } = stage;
    await tile(stage);
    await wait(1500);
    await page.evaluate(startFlickerLog);
    const report = async (label) => console.log(`\n== ${label}\n${(await page.evaluate(() => window.flickerLog.splice(0))).join("\n") || "(nothing changed)"}`);
    await wait(1000);
    await report("at rest");
    await startAgents(stage);
    await wait(1500);
    await report("sending to four agents");
    await wait(15_000);
    await report("four agents working for 15 s");
    for (const title of ["Alpha two", "Beta four", "Alpha one"]) {
      await paneOf(stage, title).locator("[data-split-pane-header] > :first-child").click();
      await wait(1800);
      await report(`making ${title} the active pane`);
    }
    await composerIn(paneOf(stage, "Beta three")).click();
    await page.keyboard.type("hello there", { delay: 60 });
    await wait(600);
    await report("typing in another pane");
    await page.keyboard.press("Meta+Alt+Shift+ArrowLeft");
    await wait(1000);
    await report("moving a pane");
    await page.keyboard.press("Meta+Alt+KeyZ");
    await wait(1500);
    await report("zoom");
    await page.keyboard.press("Meta+Alt+KeyZ");
    await wait(1500);
    await report("back from zoom");
  });
  process.exit(0);
}

fs.mkdirSync(path.join(ROOT, "out"), { recursive: true });
const results = new Map(SETUPS.map(({ name }) => [name, { idle: [], working: [], typing: [] }]));
const save = () => fs.writeFileSync(path.join(ROOT, "out", `${flags.name}.json`), JSON.stringify({ version, seconds: SECONDS, results: Object.fromEntries(results) }, null, 2));
/** Other work on the Mac would be measured too, so a run waits a while for it to end. */
async function quiet() {
  const end = Date.now() + 240_000;
  while (os.loadavg()[0] > 2 * os.cpus().length && Date.now() < end) await wait(3000);
}
async function twice(run) {
  await quiet();
  try {
    await run();
  } catch (error) {
    console.log(`again: ${error.message.split("\n")[0]}`);
    await quiet();
    await run();
  }
}
for (let round = 0; round < Number(flags.rounds); round++) {
  // Every other round runs backwards, so a busier or hotter Mac does not favour one of them.
  for (const setup of round % 2 === 0 ? SETUPS : SETUPS.toReversed()) {
    await twice(() => launch(seeded, setup, async (stage) => {
      if (setup.panes === 4) await tile(stage);
      await wait(4000);
      const idle = await measure(stage, IDLE_SECONDS, false);
      await startAgents(stage);
      await wait(4000);
      const working = await measure(stage, SECONDS, false);
      const typing = await measure(stage, 7, true);
      const all = results.get(setup.name);
      for (const [phase, result] of Object.entries({ idle, working, typing })) all[phase].push({ ...result, "Mac load": os.loadavg()[0] });
      save();
      if (round === 0) await stage.page.screenshot({ path: path.join(ROOT, "out", `bench-${setup.custom ? "quadrant" : "own"}-${setup.panes}.png`) });
      const { "CPU: total": cpu, "Memory: window MB": memoryUsed, "Agents running": agents } = working;
      console.log(`round ${round + 1}  ${setup.name.padEnd(18)} ${cpu.toFixed(0)}% CPU, ${memoryUsed.toFixed(0)} MB, typing ${typing["Typing: p95 ms"]} ms, ${agents} agents   (load ${os.loadavg()[0].toFixed(0)})`);
    }));
  }
}

for (const phase of ["idle", "working", "typing"]) {
  const names = Object.keys(results.get(SETUPS[0].name)[phase][0]);
  console.log(`\n== ${phase} (median of ${flags.rounds}, lowest–highest)`);
  console.log(["".padEnd(22), ...SETUPS.map(({ name }) => name.padEnd(24))].join(""));
  for (const metric of names) {
    const cells = SETUPS.map(({ name }) => {
      const list = results.get(name)[phase].map((run) => run[metric]);
      return `${median(list).toFixed(1)} (${Math.min(...list).toFixed(1)}–${Math.max(...list).toFixed(1)})`.padEnd(24);
    });
    console.log([metric.padEnd(22), ...cells].join(""));
  }
}
process.exit(0);
