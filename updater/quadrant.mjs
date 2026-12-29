// Keeps Quadrant matched to the T3 Code version on this Mac.
//
// It downloads only from Quadrant's GitHub releases, checks every download, and writes only to its own
// folder (~/.quadrant) and its launch agent. It never opens your threads, projects or settings, and
// sends nothing: GitHub sees a normal file download.
//
// It runs on the JavaScript runtime inside T3 Code, so nothing else has to be installed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const RELEASES = process.env.QUADRANT_RELEASES ?? "https://github.com/ozenalp22/t3code-quadrant/releases/download";
const HOME = process.env.QUADRANT_HOME ?? path.join(os.homedir(), ".quadrant");
const FRONTEND = path.join(HOME, "frontend");
const STATE = path.join(HOME, "state.json");
const LOCK = path.join(HOME, "lock");
const LABEL = "io.github.ozenalp22.quadrant";
const PLIST = path.join(os.homedir(), "Library/LaunchAgents", `${LABEL}.plist`);

const HELP = `Quadrant

  ~/.quadrant/quadrant update      Match Quadrant to your T3 Code version now
  ~/.quadrant/quadrant status      Show what is installed
  ~/.quadrant/quadrant auto on     Update by itself (the default)
  ~/.quadrant/quadrant auto off    Only update when you ask
  ~/.quadrant/quadrant uninstall   Remove Quadrant from this Mac
`;

class Stop extends Error {}

function say(text) {
  console.log(text);
  try {
    const log = path.join(HOME, "log.txt");
    if (fs.existsSync(log) && fs.statSync(log).size > 200_000) fs.renameSync(log, `${log}.old`);
    fs.appendFileSync(log, `${new Date().toISOString()} ${text}\n`);
  } catch {
    // The log is only a convenience.
  }
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return {};
  }
}
function writeState(change) {
  const next = { ...readState(), ...change };
  fs.writeFileSync(`${STATE}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
  fs.renameSync(`${STATE}.tmp`, STATE);
}

/** Every T3 Code app here, the one opened last first. */
function findApps() {
  const folders = process.env.QUADRANT_APPS?.split(":") ?? ["/Applications", path.join(os.homedir(), "Applications")];
  return folders
    .flatMap((folder) => {
      try {
        return fs.readdirSync(folder).map((name) => path.join(folder, name));
      } catch {
        return [];
      }
    })
    .filter((file) => /^T3 Code( \(\w+\))?\.app$/.test(path.basename(file)))
    .flatMap((file) => {
      const plist = path.join(file, "Contents/Info.plist");
      const read = spawnSync("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", plist], { encoding: "utf8" });
      const version = read.stdout?.trim();
      // An app that is being replaced has no readable version for a moment; the next run gets it.
      if (read.status !== 0 || !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) return [];
      return [{ file, version, changed: fs.statSync(plist).mtimeMs }];
    })
    .sort((a, b) => b.changed - a.changed);
}

function assertTrusted(address) {
  const url = new URL(address);
  const isGitHub = url.protocol === "https:" && /(^|\.)(github\.com|githubusercontent\.com)$/.test(url.hostname);
  const isLocalTest = process.env.QUADRANT_RELEASES && ["127.0.0.1", "localhost"].includes(url.hostname);
  if (!isGitHub && !isLocalTest) throw new Stop(`Refusing to download from ${url.hostname}.`);
}

async function download(address, timeout) {
  assertTrusted(address);
  const response = await fetch(address, { headers: { "user-agent": "quadrant-updater" }, signal: AbortSignal.timeout(timeout) });
  assertTrusted(response.url);
  return response;
}

/** The published build for a version, or null when there is none. */
async function findBuild(version) {
  const base = `${RELEASES}/v${version}`;
  const response = await download(`${base}/quadrant.json`, 20_000);
  if (response.status === 404) return null;
  if (!response.ok) throw new Stop(`GitHub answered ${response.status}.`);
  const build = await response.json();
  const isValid =
    build.schema === 1 &&
    build.t3code === version &&
    /^quadrant-[\w.-]+\.tar\.gz$/.test(build.file) &&
    /^[0-9a-f]{64}$/.test(build.sha256) &&
    Number.isSafeInteger(build.size);
  if (!isValid) throw new Stop("The published build description is not valid.");
  return { ...build, url: `${base}/${build.file}` };
}

async function fetchBuild(build) {
  const target = path.join(HOME, "builds", `${build.t3code}-${build.sha256.slice(0, 12)}`);
  if (fs.existsSync(path.join(target, "frontend/index.html"))) return target;
  const work = fs.mkdtempSync(path.join(HOME, "download-"));
  try {
    const archive = path.join(work, "build.tar.gz");
    const response = await download(build.url, 600_000);
    if (!response.ok) throw new Stop(`GitHub answered ${response.status} for the download.`);
    const hash = createHash("sha256");
    let size = 0;
    await pipeline(
      Readable.fromWeb(response.body),
      async function* (chunks) {
        for await (const chunk of chunks) {
          size += chunk.length;
          if (size > build.size) throw new Stop("The download is larger than it should be.");
          hash.update(chunk);
          yield chunk;
        }
      },
      fs.createWriteStream(archive),
    );
    if (size !== build.size || hash.digest("hex") !== build.sha256) {
      throw new Stop("The download does not match its published checksum, so it was thrown away.");
    }
    const list = (flags) => spawnSync("/usr/bin/tar", [flags, archive], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const names = list("-tzf");
    const isInside = names.status === 0 && names.stdout.split("\n").every((name) => !name.startsWith("/") && !name.split("/").includes(".."));
    // Before unpacking: a link could lead anything that reads the folder out of it.
    const isPlain = list("-tvzf").stdout.split("\n").every((line) => /^(-|d|$)/.test(line));
    if (!isInside || !isPlain) throw new Stop("The download has unexpected files.");
    const unpacked = path.join(work, "unpacked");
    fs.mkdirSync(unpacked);
    if (spawnSync("/usr/bin/tar", ["-xzf", archive, "-C", unpacked]).status !== 0) throw new Stop("The download could not be unpacked.");
    if (!fs.existsSync(path.join(unpacked, "frontend/index.html"))) throw new Stop("The download is incomplete.");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(unpacked, target);
    return target;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const listFiles = (root) =>
  fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)));

/**
 * Puts an interface in the folder T3 Code loads. The window reloads when index.html changes, so that
 * is written last. Files of the interface before stay until the next change: an open window can still
 * ask for them.
 */
function show(from) {
  fs.mkdirSync(FRONTEND, { recursive: true });
  const files = listFiles(from);
  const previous = readState().files ?? [];
  for (const name of files.filter((entry) => entry !== "index.html")) {
    const target = path.join(FRONTEND, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // Read and written rather than copied: T3 Code's own interface is inside its app archive.
    fs.writeFileSync(`${target}.new`, fs.readFileSync(path.join(from, name)));
    fs.renameSync(`${target}.new`, target);
  }
  const index = path.join(FRONTEND, "index.html");
  fs.writeFileSync(`${index}.new`, fs.readFileSync(path.join(from, "index.html")));
  fs.renameSync(`${index}.new`, index);
  const keep = new Set([...files, ...previous]);
  for (const name of listFiles(FRONTEND)) {
    if (!keep.has(name)) fs.rmSync(path.join(FRONTEND, name), { force: true });
  }
  return files;
}

function useUpdaterFrom(folder) {
  const own = path.join(HOME, "quadrant.mjs");
  const next = path.join(folder, ".quadrant/quadrant.mjs");
  if (!fs.existsSync(next) || fs.readFileSync(next, "utf8") === (fs.existsSync(own) ? fs.readFileSync(own, "utf8") : "")) return;
  fs.copyFileSync(next, `${own}.new`);
  fs.renameSync(`${own}.new`, own);
}

function notify(text) {
  if (!process.env.QUADRANT_AUTO) return;
  spawnSync("/usr/bin/osascript", ["-e", "on run argv", "-e", 'display notification (item 1 of argv) with title "Quadrant"', "-e", "end run", text]);
}

/** T3 Code's own interface for this version, until Quadrant has a build for it. */
function showOriginal(app, reason) {
  const { live } = readState();
  if (live?.t3code === app.version) return say(`${reason} Keeping what is shown now.`);
  const original = path.join(app.file, "Contents/Resources/app.asar/apps/server/dist/client");
  if (!fs.existsSync(path.join(original, "index.html"))) {
    throw new Stop(`${reason} T3 Code's own interface was not found in the app. Choose View > Restore Bundled Frontend.`);
  }
  const files = show(original);
  writeState({ live: { t3code: app.version, kind: "original" }, files });
  say(`${reason} Showing T3 Code's own interface until then.`);
  notify(`Not ready for T3 Code ${app.version} yet. You have T3 Code's own interface until it is.`);
}

async function update() {
  const [app] = findApps();
  if (!app) throw new Stop("T3 Code is not in your Applications folder.");
  const { live } = readState();
  let build;
  try {
    build = await findBuild(app.version);
  } catch (error) {
    // Offline or GitHub is down. A mismatched interface can break, so it does not stay.
    const why = error instanceof Stop ? error.message : "GitHub could not be reached.";
    return showOriginal(app, `Could not check for Quadrant: ${why}`);
  }
  if (!build) return showOriginal(app, `Quadrant has no build for T3 Code ${app.version} yet.`);
  const isShown = live?.kind === "quadrant" && live.sha256 === build.sha256 && fs.existsSync(path.join(FRONTEND, "index.html"));
  if (isShown) return say(`Quadrant is up to date for T3 Code ${app.version}.`);
  let folder;
  try {
    folder = await fetchBuild(build);
  } catch (error) {
    return showOriginal(app, `Could not get Quadrant for T3 Code ${app.version}: ${error.message}`);
  }
  const files = show(path.join(folder, "frontend"));
  writeState({ live: { t3code: app.version, kind: "quadrant", sha256: build.sha256 }, files });
  useUpdaterFrom(folder);
  fs.rmSync(path.join(HOME, "builds"), { recursive: true, force: true });
  say(`Quadrant for T3 Code ${app.version} is in place.`);
  if (live?.kind === "original") notify(`Quadrant is back, for T3 Code ${app.version}.`);
}

const launchctl = (...args) => spawnSync("/bin/launchctl", args, { encoding: "utf8" });
const domain = `gui/${os.userInfo().uid}`;

// macOS does not always say when an app is replaced, so this looks every minute. It only reads the
// app's file details, and starts the updater when those changed or an hour has passed.
const CHECK = `#!/bin/sh
here="$(cd "$(dirname "$0")" && pwd)"
now="$(
  IFS=:
  for folder in \${QUADRANT_APPS:-/Applications:$HOME/Applications}; do
    /usr/bin/stat -f '%N %i %c %z' "$folder/T3 Code"*.app/Contents/Info.plist 2>/dev/null
  done
)"
if [ "$now" = "$(cat "$here/seen" 2>/dev/null)" ] && [ -n "$(/usr/bin/find "$here/seen" -mmin -60)" ]; then exit 0; fi
"$here/quadrant" update && printf '%s\\n' "$now" > "$here/seen"
`;

function writeCheck() {
  fs.writeFileSync(path.join(HOME, "check.new"), CHECK, { mode: 0o755 });
  fs.renameSync(path.join(HOME, "check.new"), path.join(HOME, "check"));
}

function setAuto(isOn) {
  launchctl("bootout", `${domain}/${LABEL}`);
  if (!isOn) {
    fs.rmSync(PLIST, { force: true });
    return say("Quadrant no longer updates by itself. Run ~/.quadrant/quadrant update after T3 Code updates.");
  }
  const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  writeCheck();
  fs.writeFileSync(
    PLIST,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${escape(path.join(HOME, "check"))}</string></array>
  <key>EnvironmentVariables</key><dict><key>QUADRANT_AUTO</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>60</integer>
  <key>WatchPaths</key><array><string>/Applications</string></array>
  <key>ThrottleInterval</key><integer>15</integer>
</dict></plist>
`,
  );
  const started = launchctl("bootstrap", domain, PLIST);
  if (started.status !== 0) throw new Stop(`macOS did not accept the automatic update: ${started.stderr.trim()}`);
  say("Quadrant updates by itself from now on.");
}

function status() {
  const { live } = readState();
  const [app] = findApps();
  console.log(`T3 Code:   ${app ? `${app.version} (${app.file})` : "not found"}`);
  console.log(`Showing:   ${live ? `${live.kind === "quadrant" ? "Quadrant" : "T3 Code's own interface"} for ${live.t3code}` : "nothing yet"}`);
  console.log(`Automatic: ${fs.existsSync(PLIST) ? "on" : "off"}`);
  console.log(`Folder:    ${FRONTEND}`);
}

function uninstall() {
  launchctl("bootout", `${domain}/${LABEL}`);
  fs.rmSync(PLIST, { force: true });
  fs.rmSync(HOME, { recursive: true, force: true });
  console.log("Quadrant is removed. In T3 Code, choose View > Restore Bundled Frontend.");
}

function takeLock() {
  try {
    const pid = Number(fs.readFileSync(LOCK, "utf8"));
    process.kill(pid, 0);
    if (pid !== process.pid) return false;
  } catch {
    // No lock, or the process that made it is gone.
  }
  fs.writeFileSync(LOCK, String(process.pid));
  return true;
}

const [command = "help", argument] = process.argv.slice(2);
let locked = false;
try {
  if (command === "status") status();
  else if (command === "uninstall") uninstall();
  else if (command === "auto" && ["on", "off"].includes(argument)) setAuto(argument === "on");
  else if (command === "update") {
    fs.mkdirSync(HOME, { recursive: true });
    locked = takeLock();
    if (locked) await update();
    else console.log("Another update is running.");
  } else console.log(HELP);
} catch (error) {
  say(error instanceof Stop ? error.message : `Something went wrong: ${error.stack}`);
  process.exitCode = 1;
} finally {
  if (locked) fs.rmSync(LOCK, { force: true });
}
