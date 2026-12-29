#!/usr/bin/env node
// Writes t3/quadrant.json, which t3extensions.com reads: which release fits which T3 Code version.
//   node scripts/t3extensions.mjs       the workflow runs it after every release; needs `gh`, signed in
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const REPO = process.env.GITHUB_REPOSITORY ?? "ozenalp22/t3code-quadrant";
const file = path.join(ROOT, "t3/quadrant.json");
const media = `https://raw.githubusercontent.com/${REPO}/main/media`;

function gh(...args) {
  const result = spawnSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 26 });
  if (result.status !== 0) throw new Error(`gh ${args.join(" ")}\n${result.stderr}`);
  return result.stdout;
}

const found = await Promise.all(
  JSON.parse(gh("api", `repos/${REPO}/releases?per_page=100`))
    .filter((release) => !release.draft && release.assets.some((asset) => asset.name === "quadrant.json"))
    .map(async (release) => {
      const base = `https://github.com/${REPO}/releases/download/${release.tag_name}`;
      const response = await fetch(`${base}/quadrant.json`);
      if (!response.ok) throw new Error(`${release.tag_name} answered ${response.status}`);
      const build = await response.json();
      // Its installer cannot open the archives from before layout 2.
      if (build.layout !== 2) return [];
      return [{ version: build.t3code, isStable: !release.prerelease, published: release.published_at, url: `${base}/${build.file}`, sha256: build.sha256 }];
    }),
);
const builds = found.flat().sort((a, b) => b.published.localeCompare(a.published)).slice(0, 32);
const stable = builds.find((build) => build.isStable) ?? builds[0];
if (!stable) {
  console.log("No release its installer can open yet.");
  process.exit(0);
}

const listing = {
  $schema: "https://t3extensions.com/schema/frontend.json",
  name: "quadrant",
  title: "Quadrant",
  tagline: "See up to four live threads at once, tiled side by side.",
  description:
    "Drag threads from the sidebar into a split of two, three or four, from any mix of projects and machines. Move panes by their header, resize each row on its own, and zoom into one with a shortcut. The thread details, terminal and side panel follow the pane you click. With one pane it uses about as much CPU as T3 Code's own interface. Every build is made for one T3 Code version and tested in the real app. On a Mac, the installer in the README also follows T3 Code's updates by itself.",
  author: { name: "ozenalp22", handle: "@ozenalp22", url: "https://github.com/ozenalp22" },
  repo: `https://github.com/${REPO}`,
  t3Versions: builds.map((build) => build.version),
  tags: ["split-view", "layout", "productivity", "keyboard"],
  install: {
    type: "github-release",
    url: stable.url,
    sha256: stable.sha256,
    builds: Object.fromEntries(builds.map(({ version, url, sha256 }) => [version, { url, sha256 }])),
  },
  highlights: [
    "Two, three or four threads tile by themselves",
    "Drag to place, swap and resize panes",
    "Shortcuts to move between panes, zoom and close",
    "Your split comes back after a restart",
  ],
  screenshots: [
    { src: `${media}/four-panes.webp`, alt: "Four agents working in four panes, each on a different project" },
    { src: `${media}/four-panes-dark.webp`, alt: "The same four panes in dark mode" },
  ],
};
const same = (text) => JSON.stringify({ ...JSON.parse(text), updatedAt: null }) === JSON.stringify({ ...listing, updatedAt: null });
if (fs.existsSync(file) && same(fs.readFileSync(file, "utf8"))) {
  console.log("t3/quadrant.json is up to date.");
} else {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ ...listing, updatedAt: new Date().toISOString().slice(0, 10) }, null, 2)}\n`);
  console.log(`t3/quadrant.json: ${listing.t3Versions.join(", ")}`);
}
