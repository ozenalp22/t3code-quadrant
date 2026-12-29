#!/usr/bin/env node
// Moves Quadrant's hooks to a new T3 Code version after a conflict.
//   node scripts/patch.mjs <version>          makes work/<version> with the conflicts marked
//   node scripts/patch.mjs <version> --save   writes patches/<version>.patch and src/ from it
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const UPSTREAM = "https://github.com/pingdotgg/t3code.git";
const [version, action] = process.argv.slice(2);
if (!version) {
  console.error("Usage: node scripts/patch.mjs <T3 Code version> [--save]");
  process.exit(2);
}
const work = path.join(ROOT, "work", `patch-${version}`);
function git(args, allowFailure = false) {
  const result = spawnSync("git", args, { cwd: work, maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0 && !allowFailure) {
    console.error(result.stderr.toString());
    process.exit(1);
  }
  return result.stdout;
}
const ownFiles = fs
  .readdirSync(path.join(ROOT, "src"), { recursive: true })
  .filter((name) => name !== "translations.json" && fs.statSync(path.join(ROOT, "src", name)).isFile());

if (action === "--save") {
  const marked = spawnSync("grep", ["-rlE", "^(<<<<<<<|>>>>>>>) ", "apps/web/src", "packages/client-runtime"], { cwd: work, encoding: "utf8" });
  if (marked.stdout.trim()) {
    console.error(`These files still have conflicts:\n${marked.stdout}`);
    process.exit(1);
  }
  git(["add", "--all"]);
  for (const name of ownFiles) fs.copyFileSync(path.join(work, name), path.join(ROOT, "src", name));
  const edited = git(["diff", "--cached", "--name-only", "--diff-filter=M", `v${version}`]).toString().split("\n").filter(Boolean);
  const patch = git(["diff", "--cached", "--full-index", "--binary", `v${version}`, "--", ...edited]);
  fs.writeFileSync(path.join(ROOT, "patches", `${version}.patch`), patch);
  console.log(`Saved patches/${version}.patch. Now run: node scripts/build.mjs ${version}`);
} else {
  const newest = fs
    .readdirSync(path.join(ROOT, "patches"))
    .map((name) => name.replace(/\.patch$/, ""))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .at(-1);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  git(["init", "--quiet"]);
  for (const tag of new Set([version, newest])) {
    git(["fetch", "--quiet", "--depth", "1", UPSTREAM, `refs/tags/v${tag}:refs/tags/v${tag}`]);
  }
  git(["checkout", "--quiet", `v${version}`]);
  git(["apply", "--3way", "--index", path.join(ROOT, "patches", `${newest}.patch`)], true);
  for (const name of ownFiles) {
    fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, "src", name), path.join(work, name));
  }
  console.log(`Edit ${work}\n`);
  console.log(git(["status", "--short"]).toString().split("\n").filter((line) => /^(U|.U|AA)/.test(line)).join("\n") || "Nothing conflicts.");
  console.log(`\nThen run: node scripts/patch.mjs ${version} --save`);
}
