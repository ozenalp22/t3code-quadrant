#!/usr/bin/env node
// Builds Quadrant for one T3 Code version: gets T3 Code's source, adds Quadrant, checks it and packs it.
//   node scripts/build.mjs <version> [--app <T3 Code.app>] [--quick] [--source-only]
// --app also tries the build in that app. --quick skips the tests. --source-only stops before building.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");
const UPSTREAM = "https://github.com/pingdotgg/t3code.git";
const SCENARIOS = ["grid", "input", "move", "keys"].map((name) => `scenarios/thread-split-${name}.e2e.ts`);
const TESTS = [
  "apps/web/src/threadSplit.test.ts",
  "apps/web/src/hooks/useHandleNewThread.test.ts",
  "apps/web/src/components/threadActionMenu.logic.test.ts",
  "apps/web/src/components/ChatView.browser.test.tsx",
  "apps/web/src/components/chat/threadContextDrag.browser.test.tsx",
  "apps/web/src/components/chat/useChatShortcuts.browser.test.tsx",
  "apps/web/src/components/chat/useComposerStash.browser.test.tsx",
  "apps/web/src/components/sidebar/",
  "apps/web/src/components/Sidebar",
];

class Stop extends Error {}
/** Something around the build failed, such as a download, so no change to Quadrant would help. */
class SetupStop extends Stop {}

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    app: { type: "string" },
    quick: { type: "boolean" },
    "source-only": { type: "boolean" },
  },
});
const version = positionals[0]?.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? "")) {
  console.error("Usage: node scripts/build.mjs <T3 Code version> [--app <T3 Code.app>] [--quick] [--source-only]");
  process.exit(2);
}
const source = path.join(ROOT, "work", version);
const out = path.join(ROOT, "out", version);
const logs = path.join(out, "logs");

function git(args, { cwd = source, allowFailure = false } = {}) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0 && !allowFailure) throw new SetupStop(`git ${args[0]} failed:\n${result.stderr.trim()}`);
  return { ok: result.status === 0, text: result.stdout.trim(), error: result.stderr.trim() };
}

const children = new Set();
function stopGroup(child) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    // It already ended.
  }
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    for (const child of children) stopGroup(child);
    process.exit(130);
  });
}

async function step(label, command, args, { cwd = source, env, timeout = 900_000, isSetup = false } = {}) {
  const started = Date.now();
  const file = path.join(logs, `${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}.log`);
  const log = fs.openSync(file, "w");
  const bins = [path.join(cwd, "node_modules/.bin"), path.join(source, "node_modules/.bin")];
  const { VITE_HTTP_URL: _http, VITE_WS_URL: _ws, ...base } = process.env;
  // Through a shell: pnpm can be a script without an interpreter line, which only a shell starts.
  const child = spawn("/bin/sh", ["-c", '"$@"', "sh", command, ...args], {
    cwd,
    env: { ...base, PATH: [...bins, process.env.PATH].join(path.delimiter), CI: "1", ...env },
    stdio: ["ignore", log, log],
    detached: true,
  });
  children.add(child);
  const timer = setTimeout(() => stopGroup(child), timeout);
  const code = await new Promise((resolve) => child.once("exit", (status) => resolve(status ?? 1)));
  clearTimeout(timer);
  children.delete(child);
  fs.closeSync(log);
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`  ${code === 0 ? "✓" : "✗"} ${label} (${seconds}s)`);
  if (code === 0) return;
  const tail = fs.readFileSync(file, "utf8").trim().split("\n").slice(-40).join("\n");
  throw new (isSetup ? SetupStop : Stop)(`${label} failed on T3 Code ${version}.\n\n${tail}`);
}

async function together(steps) {
  const failed = (await Promise.allSettled(steps)).find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}

const patches = () =>
  fs
    .readdirSync(path.join(ROOT, "patches"))
    .filter((name) => name.endsWith(".patch"))
    .map((name) => name.slice(0, -".patch".length));

const fetchTag = (tag) =>
  git(["fetch", "--quiet", "--depth", "1", UPSTREAM, `refs/tags/v${tag}:refs/tags/v${tag}`]);

/** The patch made for this version, then the ones made for the nearest versions. */
function patchOrder() {
  const key = (text) => text.split(/[^0-9]+/).filter(Boolean).map((part) => part.padStart(12, "0")).join(".");
  // A stable release comes after its own nightlies.
  const rank = (text) => (text.includes("-") ? key(text) : `${key(text)}.~`);
  const all = patches().sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
  const below = all.filter((name) => rank(name) <= rank(version)).reverse();
  return [...below, ...all.filter((name) => !below.includes(name))];
}

function applyHooks() {
  const problems = [];
  for (const base of patchOrder()) {
    // A three-way merge needs the files the patch was made from.
    if (base !== version) fetchTag(base);
    const file = path.join(ROOT, "patches", `${base}.patch`);
    const applied = git(["apply", "--3way", "--index", file], { allowFailure: true });
    if (applied.ok) return base;
    const files = git(["diff", "--name-only", "--diff-filter=U"], { allowFailure: true }).text;
    problems.push(`With the patch for ${base}:\n${files ? files.replaceAll(/^/gm, "  ") : applied.error}`);
    git(["reset", "--quiet", "--hard"]);
  }
  throw new Stop(
    `T3 Code ${version} changed code Quadrant plugs into.\n\n${problems.join("\n\n")}\n\n` +
      `Fix it with: node scripts/patch.mjs ${version}`,
  );
}

function addTranslations() {
  const all = JSON.parse(fs.readFileSync(path.join(ROOT, "src/translations.json"), "utf8"));
  for (const [language, entries] of Object.entries(all)) {
    const file = path.join(source, "apps/web/src/i18n/translations", `${language}.json`);
    if (!fs.existsSync(file)) continue;
    const own = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, `${JSON.stringify({ ...own, ...entries }, null, 2)}\n`);
  }
}

function prepareSource() {
  fs.rmSync(source, { recursive: true, force: true });
  fs.mkdirSync(source, { recursive: true });
  git(["init", "--quiet"]);
  git(["config", "user.name", "Quadrant build"]);
  git(["config", "user.email", "build@localhost"]);
  fetchTag(version);
  git(["checkout", "--quiet", `v${version}`]);
  const base = applyHooks();
  fs.cpSync(path.join(ROOT, "src"), source, {
    recursive: true,
    filter: (name) => path.basename(name) !== "translations.json",
  });
  addTranslations();
  const config = path.join(source, "scripts/e2e.config.ts");
  // The scenarios need room for four panes.
  fs.writeFileSync(config, fs.readFileSync(config, "utf8").replace(/viewport: \{ width: \d+, height: \d+ \}/, "viewport: { width: 1710, height: 769 }"));
  git(["add", "--all"]);
  git(["-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", `Quadrant on T3 Code ${version}`]);
  console.log(`  ✓ Source (patch for ${base})`);
  return base;
}

function pack() {
  const frontend = path.join(out, "frontend");
  fs.rmSync(frontend, { recursive: true, force: true });
  fs.cpSync(path.join(source, "apps/web/dist"), frontend, { recursive: true });
  let hasSplitView = false;
  for (const name of fs.readdirSync(frontend, { recursive: true })) {
    if (!/\.(js|css|html|json)$/.test(name)) continue;
    const text = fs.readFileSync(path.join(frontend, name), "utf8");
    if (text.includes("t3code:thread-split:v1")) hasSplitView = true;
    if (process.env.HOME && text.includes(process.env.HOME)) throw new Stop(`${name} contains a path from this machine.`);
  }
  if (!hasSplitView) throw new Stop("The build does not contain the split view.");
}

function archive(base) {
  const name = `quadrant-${version}.tar.gz`;
  const stage = path.join(out, "stage");
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage);
  fs.renameSync(path.join(out, "frontend"), path.join(stage, "frontend"));
  // Hidden, so an installer that expects one folder in an archive finds only the interface.
  fs.mkdirSync(path.join(stage, ".quadrant"));
  for (const file of ["LICENSE", "updater/quadrant.mjs"]) {
    fs.copyFileSync(path.join(ROOT, file), path.join(stage, ".quadrant", path.basename(file)));
  }
  const packed = spawnSync("tar", ["-czf", path.join(out, name), "-C", stage, "frontend", ".quadrant"], {
    encoding: "utf8",
    // Keeps macOS metadata files out of the archive.
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
  if (packed.status !== 0) throw new Stop(`tar failed:\n${packed.stderr}`);
  fs.renameSync(path.join(stage, "frontend"), path.join(out, "frontend"));
  fs.rmSync(stage, { recursive: true });
  const bytes = fs.readFileSync(path.join(out, name));
  const commit = git(["rev-parse", "HEAD"], { cwd: ROOT, allowFailure: true });
  const manifest = {
    schema: 1,
    layout: 2,
    t3code: version,
    file: name,
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    commit: commit.ok ? commit.text : null,
    patch: base,
  };
  fs.writeFileSync(path.join(out, "quadrant.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`  ✓ Packed ${name} (${Math.round(bytes.length / 1048576)} MB)`);
}

async function main() {
  console.log(`Quadrant for T3 Code ${version}`);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(logs, { recursive: true });
  const base = prepareSource();
  if (options["source-only"]) return;
  const filters = ["t3...", "@t3tools/scripts...", "@t3tools/web...", "./oxlint-plugin-t3code", "."];
  await step("Dependencies", "pnpm", ["install", "--frozen-lockfile", ...filters.flatMap((name) => ["--filter", name])], { isSetup: true });
  if (!options.quick) {
    // The version T3 Code's tests use. It does nothing when this computer has it.
    const folder = ["apps/web", "scripts"].map((name) => path.join(source, name)).find((name) => fs.existsSync(path.join(name, "node_modules/.bin/playwright")));
    if (!folder) throw new Stop("T3 Code's tests no longer use Playwright, so build.mjs cannot get their browser.");
    await step("Test browser", "playwright", ["install", "--only-shell", "chromium"], { cwd: folder, isSetup: true });
  }
  const changed = git(["diff", "--name-only", "--diff-filter=d", `v${version}`, "HEAD"])
    .text.split("\n")
    .filter((file) => /\.tsx?$/.test(file));
  await together([
    step("Types and lint", "effect-tsgo", ["vp", "check", "--no-fmt", ...changed]),
    step("Build", "vp", ["build"], { cwd: path.join(source, "apps/web"), env: { T3CODE_WEB_SOURCEMAP: "0" } }),
  ]);
  pack();
  if (!options.quick) {
    const tests = TESTS.filter((name) => {
      const file = path.join(source, name);
      if (fs.existsSync(file)) return true;
      return fs.existsSync(path.dirname(file)) && fs.readdirSync(path.dirname(file)).some((entry) => entry.startsWith(path.basename(file)));
    });
    await step("Tests", "vp", ["test", "run", ...tests]);
    await step("Browser walkthrough", "e2e", ["run", "--target", "web", "--retries", "1", ...SCENARIOS], {
      cwd: path.join(source, "scripts"),
      env: { E2E_TELEMETRY_DISABLED: "1" },
    });
  }
  if (options.app) {
    await step("Real app", process.execPath, [path.join(ROOT, "scripts/app-test.mjs"), options.app, path.join(out, "frontend"), source, logs], {
      cwd: path.join(source, "scripts"),
      timeout: 360_000,
    });
  }
  archive(base);
}

try {
  await main();
} catch (error) {
  const message = error instanceof Stop ? error.message : error.stack;
  console.error(`\n${message}`);
  if (fs.existsSync(out)) {
    fs.writeFileSync(path.join(out, "failure.txt"), `${message}\n`);
    // Starts the coding agent in the workflow.
    if (error instanceof Stop && !(error instanceof SetupStop)) fs.writeFileSync(path.join(out, "repairable"), "yes\n");
  }
  process.exitCode = 1;
}
