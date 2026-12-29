// Runs the updater against made-up apps and a made-up release server.
//   node --test updater/quadrant.test.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const UPDATER = path.join(import.meta.dirname, "quadrant.mjs");

async function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "quadrant-test-")));
  const home = path.join(root, "home");
  const apps = path.join(root, "apps");
  const releases = new Map();
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push(request.url);
    const body = releases.get(request.url);
    if (body === undefined) return response.writeHead(404).end();
    if (typeof body === "string" && body.startsWith("redirect:")) {
      return response.writeHead(302, { location: body.slice("redirect:".length) }).end();
    }
    response.writeHead(200).end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const address = `http://127.0.0.1:${server.address().port}`;

  function installApp(version, name = "T3 Code (Beta)") {
    const contents = path.join(apps, `${name}.app`, "Contents");
    const client = path.join(contents, "Resources/app.asar/apps/server/dist/client");
    fs.rmSync(path.dirname(contents), { recursive: true, force: true });
    fs.mkdirSync(path.join(client, "assets"), { recursive: true });
    fs.writeFileSync(path.join(client, "index.html"), `original ${version}`);
    fs.writeFileSync(path.join(client, "assets", `original-${version}.js`), "original");
    fs.writeFileSync(
      path.join(contents, "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`,
    );
  }
  function publish(version, { content = "quadrant", change = {}, evil } = {}) {
    const stage = fs.mkdtempSync(path.join(root, "stage-"));
    fs.mkdirSync(path.join(stage, "frontend/assets"), { recursive: true });
    fs.writeFileSync(path.join(stage, "frontend/index.html"), `${content} ${version}`);
    fs.writeFileSync(path.join(stage, `frontend/assets/${content}-${version}.js`), content);
    fs.mkdirSync(path.join(stage, ".quadrant"));
    fs.copyFileSync(UPDATER, path.join(stage, ".quadrant/quadrant.mjs"));
    if (evil) fs.symlinkSync("/etc", path.join(stage, "frontend/link"));
    const file = `quadrant-${version}.tar.gz`;
    spawnSync("tar", ["-czf", path.join(root, file), "-C", stage, "."]);
    const bytes = fs.readFileSync(path.join(root, file));
    const manifest = { schema: 1, t3code: version, file, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), ...change };
    releases.set(`/v${version}/quadrant.json`, JSON.stringify(manifest));
    releases.set(`/v${version}/${file}`, bytes);
  }
  const run = (args = ["update"], env = {}) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [UPDATER, ...args], {
        env: { PATH: process.env.PATH, HOME: root, QUADRANT_HOME: home, QUADRANT_APPS: apps, QUADRANT_RELEASES: address, ...env },
      });
      let output = "";
      child.stdout.on("data", (data) => (output += data));
      child.stderr.on("data", (data) => (output += data));
      child.once("exit", (code) => resolve({ code, output }));
    });
  const shown = () => fs.readFileSync(path.join(home, "frontend/index.html"), "utf8");
  const assets = () => fs.readdirSync(path.join(home, "frontend/assets")).sort();
  return { home, releases, requests, installApp, publish, run, shown, assets };
}

test("installs the matching build, and then has nothing to do", async (t) => {
  const { installApp, publish, run, shown, requests } = await setup(t);
  installApp("0.1.18");
  publish("0.1.18");
  assert.equal((await run()).code, 0);
  assert.equal(shown(), "quadrant 0.1.18");
  requests.length = 0;
  assert.match((await run()).output, /up to date/);
  assert.deepEqual(requests, ["/v0.1.18/quadrant.json"]);
});

test("follows the app to a new version and to another channel", async (t) => {
  const { installApp, publish, run, shown, assets } = await setup(t);
  installApp("0.1.18");
  publish("0.1.18");
  await run();
  installApp("0.1.19-nightly.20261229.6965", "T3 Code (Nightly)");
  publish("0.1.19-nightly.20261229.6965");
  await run();
  assert.equal(shown(), "quadrant 0.1.19-nightly.20261229.6965");
  // An open window can still ask for the files of the version before.
  assert.equal(assets().length, 2);
});

test("shows T3 Code's own interface until there is a build, then returns", async (t) => {
  const { installApp, publish, run, shown } = await setup(t);
  installApp("0.1.18");
  publish("0.1.18");
  await run();
  installApp("0.1.19");
  assert.match((await run()).output, /no build for T3 Code 0\.1\.19 yet/);
  assert.equal(shown(), "original 0.1.19");
  assert.match((await run()).output, /Keeping what is shown/);
  publish("0.1.19");
  await run();
  assert.equal(shown(), "quadrant 0.1.19");
});

test("takes a corrected build for the same version", async (t) => {
  const { installApp, publish, run, shown } = await setup(t);
  installApp("0.1.18");
  publish("0.1.18");
  await run();
  publish("0.1.18", { content: "fixed" });
  await run();
  assert.equal(shown(), "fixed 0.1.18");
});

test("throws away a download that does not match its checksum", async (t) => {
  const { home, installApp, publish, run, shown } = await setup(t);
  installApp("0.1.18");
  publish("0.1.18", { change: { sha256: "0".repeat(64) } });
  assert.match((await run()).output, /does not match its published checksum/);
  assert.equal(shown(), "original 0.1.18");
  assert.deepEqual(fs.readdirSync(home).filter((name) => name.startsWith("download-")), []);
});

test("the minute check starts the updater only when T3 Code was replaced", async (t) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "quadrant check ")));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const text = fs.readFileSync(UPDATER, "utf8");
  // The script as the updater writes it: its own source, with the escapes resolved.
  const source = /const CHECK = (`[\s\S]*?\n`);/.exec(text)[1];
  fs.writeFileSync(path.join(folder, "check"), new Function(`return ${source}`)(), { mode: 0o755 });
  fs.writeFileSync(path.join(folder, "quadrant"), '#!/bin/sh\necho "$1" >> "$(dirname "$0")/runs"\n[ ! -f "$(dirname "$0")/broken" ]\n', { mode: 0o755 });
  const contents = path.join(folder, "my apps/T3 Code (Nightly).app/Contents");
  fs.mkdirSync(contents, { recursive: true });
  const install = (version) => {
    fs.rmSync(path.join(contents, "Info.plist"), { force: true });
    fs.writeFileSync(path.join(contents, "Info.plist"), version);
  };
  const runs = () => {
    spawnSync(path.join(folder, "check"), { env: { PATH: process.env.PATH, HOME: folder, QUADRANT_APPS: `${folder}/none:${folder}/my apps` } });
    return fs.existsSync(path.join(folder, "runs")) ? fs.readFileSync(path.join(folder, "runs"), "utf8").trim().split("\n").length : 0;
  };
  install("1");
  assert.equal(runs(), 1, "the first time");
  assert.equal(runs(), 1, "nothing changed");
  install("22");
  fs.writeFileSync(path.join(folder, "broken"), "");
  assert.equal(runs(), 2, "T3 Code was replaced");
  assert.equal(runs(), 3, "the update failed, so it is tried again");
  fs.rmSync(path.join(folder, "broken"));
  assert.equal(runs(), 4);
  assert.equal(runs(), 4, "it worked, so it stops");
  const old = Date.now() / 1000 - 3700;
  fs.utimesSync(path.join(folder, "seen"), old, old);
  assert.equal(runs(), 5, "an hour passed");
});

test("keeps a working Quadrant when the network is down", async (t) => {
  const { installApp, publish, run, shown } = await setup(t);
  installApp("0.1.18");
  publish("0.1.18");
  await run();
  await run(["update"], { QUADRANT_RELEASES: "http://127.0.0.1:9" });
  assert.equal(shown(), "quadrant 0.1.18");
});

test("refuses links in a download and downloads from elsewhere", async (t) => {
  const { installApp, publish, run, shown, releases } = await setup(t);
  installApp("0.1.18");
  publish("0.1.18", { evil: true });
  assert.match((await run()).output, /unexpected files/);
  assert.equal(shown(), "original 0.1.18");
  releases.set("/v0.1.18/quadrant.json", "redirect:https://example.com/quadrant.json");
  assert.match((await run()).output, /Refusing to download from example\.com/);
});

test("says what to do without T3 Code", async (t) => {
  const { run } = await setup(t);
  const { code, output } = await run();
  assert.equal(code, 1);
  assert.match(output, /not in your Applications folder/);
});
