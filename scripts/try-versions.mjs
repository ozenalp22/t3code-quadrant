#!/usr/bin/env node
// Shows which recent T3 Code versions the patches apply to, without building them.
//   node scripts/try-versions.mjs [how many, 20 by default]
// Needs `gh`, signed in.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const count = Number(process.argv[2] ?? 20);
const listed = spawnSync("gh", ["api", "repos/pingdotgg/t3code/releases?per_page=100"], { encoding: "utf8", maxBuffer: 1 << 28 });
if (listed.status !== 0) throw new Error(listed.stderr);
const versions = JSON.parse(listed.stdout)
  .filter((release) => /^v\d+\.\d+\.\d+(-nightly\.[\d.]+)?$/.test(release.tag_name))
  .sort((a, b) => b.published_at.localeCompare(a.published_at))
  .slice(0, count)
  .map((release) => release.tag_name.slice(1));

const queue = [...versions];
const results = new Map();
async function worker() {
  for (let version = queue.shift(); version; version = queue.shift()) {
    const work = path.join(ROOT, "work", version);
    if (fs.existsSync(work)) {
      results.set(version, "skipped: work/ already has it");
      continue;
    }
    let output = "";
    const child = spawn(process.execPath, [path.join(ROOT, "scripts/build.mjs"), version, "--source-only"], { cwd: ROOT });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (output += data));
    const code = await new Promise((resolve) => child.once("exit", resolve));
    const files = [...new Set(output.match(/^ {2}(apps|packages)\S+/gm) ?? [])].map((name) => name.trim());
    results.set(version, code === 0 ? `fits   ${output.match(/patch for \S+(?=\))/)?.[0]}` : `needs work   ${files.join(", ") || output.trim().split("\n").at(-1)}`);
    fs.rmSync(work, { recursive: true, force: true });
    fs.rmSync(path.join(ROOT, "out", version), { recursive: true, force: true });
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
for (const version of versions) console.log(`${version.padEnd(32)} ${results.get(version)}`);
