#!/usr/bin/env node
// Decides which T3 Code versions to build, and prints them for the workflow as a JSON list.
//   REBUILD=true builds the newest versions again, after a change to Quadrant itself.
//   VERSION=<v> builds only that one.
// Needs `gh`, signed in.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

import { fingerprint } from "./fingerprint.mjs";

const UPSTREAM = "pingdotgg/t3code";
const REPO = process.env.GITHUB_REPOSITORY;

function gh(...args) {
  const result = spawnSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`gh ${args.join(" ")}\n${result.stderr}`);
  return result.stdout;
}

const upstream = JSON.parse(gh("api", `repos/${UPSTREAM}/releases?per_page=60`)).filter((release) => !release.draft);
const newest = (pattern) =>
  upstream
    .filter((release) => pattern.test(release.tag_name))
    .sort((a, b) => b.published_at.localeCompare(a.published_at))[0]
    ?.tag_name.slice(1);
const latestStable = JSON.parse(gh("api", `repos/${UPSTREAM}/releases/latest`)).tag_name.slice(1);
const nightly = newest(/^v\d+\.\d+\.\d+-nightly\.[\d.]+$/);

// Versions taken back after a release: without this, the next hour would publish them again.
const blocked = JSON.parse(fs.readFileSync(new URL("../blocked.json", import.meta.url), "utf8"));

let wanted;
if (process.env.VERSION) wanted = [process.env.VERSION.replace(/^v/, "")];
else {
  const published = new Set(
    JSON.parse(gh("api", `repos/${REPO}/releases?per_page=100`))
      .filter((release) => release.assets.some((asset) => asset.name === "quadrant.json"))
      .map((release) => release.tag_name.replace(/^t3-v/, "")),
  );
  // A version that already failed with this same Quadrant would fail again.
  const failed = JSON.parse(gh("issue", "list", "-R", REPO, "--label", "needs-porting", "--state", "open", "--json", "author,body,comments"))
    .flatMap((issue) => [issue, ...issue.comments])
    // Anyone can comment; only the workflow marks a version as failed.
    .filter((entry) => /^(app\/)?github-actions(\[bot\])?$/.test(entry.author?.login))
    .map((entry) => entry.body)
    .join("\n");
  const own = fingerprint();
  wanted = [latestStable, nightly]
    .filter(Boolean)
    .filter((version) => process.env.REBUILD === "true" || !published.has(version))
    .filter((version) => !blocked.includes(version))
    .filter((version) => !failed.includes(`<!-- ${version}@${own} -->`));
}
const versions = [...new Set(wanted)];
for (const version of versions) {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) throw new Error(`${version} is not a version`);
}
console.error(`Stable ${latestStable}, nightly ${nightly}. To build: ${versions.join(", ") || "nothing"}`);
const list = JSON.stringify(versions);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `versions=${list}\n`);
console.log(list);
