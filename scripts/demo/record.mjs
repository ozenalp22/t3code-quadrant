#!/usr/bin/env node
// Records the README's animations from the real interface, with made-up projects and a replayed agent.
//   node scripts/demo/record.mjs <version> [clip...]
// Needs a finished `node scripts/build.mjs <version>` for its source, and ffmpeg and img2webp.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { transcript } from "./conversations.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const [version, ...only] = process.argv.slice(2);
const source = path.join(ROOT, "work", version);
const scripts = path.join(source, "scripts");
const media = path.join(ROOT, "media");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "quadrant-demo-"));
const FPS = 20;
const OUTPUT_WIDTH = 1280;

const replay = path.join(source, "apps/server/scripts/dev-replay");
const files = {
  "showcase_transcript.ndjson": "storefront",
  "command_output_transcript.ndjson": "billing-api",
  "bench_heavy_transcript.ndjson": "docs-site",
  "bench_stream_transcript.ndjson": "mobile-app",
};
// A plain prompt: the real one can show who records this.
const shell = path.join(work, "shell");
fs.mkdirSync(shell);
fs.writeFileSync(path.join(shell, ".zshrc"), "PROMPT='%F{blue}%1~%f %F{8}❯%f '\n");
const originals = new Map(Object.keys(files).map((name) => [name, fs.readFileSync(path.join(replay, name))]));
const scenario = path.join(scripts, "scenarios/zz-quadrant-demo.e2e.ts");
const agent = path.join(source, "apps/server/scripts/dev-replay-agent.ts");
const agentText = fs.readFileSync(agent, "utf8");
try {
  fs.writeFileSync(agent, agentText.replaceAll(/(\{ id: "(?:showcase|command-output|bench-heavy|bench-stream)", name: |id: "command-output",\s+name: )"[^"]+"/g, '$1"Demo agent"'));
  for (const [name, project] of Object.entries(files)) fs.writeFileSync(path.join(replay, name), transcript(project));
  fs.writeFileSync(
    scenario,
    fs
      .readFileSync(path.join(import.meta.dirname, "demo.e2e.ts.txt"), "utf8")
      .replace("__OUT__", JSON.stringify(work))
      .replace("__ONLY__", JSON.stringify(only)),
  );
  const run = spawnSync("e2e", ["run", "--target", "web", "--retries", "0", "scenarios/zz-quadrant-demo.e2e.ts"], {
    cwd: scripts,
    env: {
      ...process.env,
      E2E_TELEMETRY_DISABLED: "1",
      SHELL: "/bin/zsh",
      ZDOTDIR: shell,
      T3_SCENARIO_INHERIT_ENV: "SHELL,ZDOTDIR",
      PATH: [path.join(scripts, "node_modules/.bin"), path.join(source, "node_modules/.bin"), process.env.PATH].join(path.delimiter),
    },
    stdio: "inherit",
  });
  if (run.status !== 0) process.exitCode = 1;
} finally {
  for (const [name, bytes] of originals) fs.writeFileSync(path.join(replay, name), bytes);
  fs.writeFileSync(agent, agentText);
  fs.rmSync(scenario, { force: true });
}

fs.mkdirSync(media, { recursive: true });
for (const name of fs.readdirSync(work)) {
  const folder = path.join(work, name);
  if (!fs.existsSync(path.join(folder, "frames.json"))) continue;
  const { started, ended, frames } = JSON.parse(fs.readFileSync(path.join(folder, "frames.json"), "utf8"));
  if (frames.length === 0) continue;
  // The browser sends a frame when something changes; hold each until the next one.
  const list = frames.flatMap((frame, index) => {
    const from = index === 0 ? started : frame.at;
    const until = frames[index + 1]?.at ?? ended;
    return [`file '${path.join(folder, frame.file)}'`, `duration ${Math.max(0.001, until - from).toFixed(4)}`];
  });
  fs.writeFileSync(path.join(folder, "list.txt"), `${list.join("\n")}\nfile '${path.join(folder, frames.at(-1).file)}'\n`);
  const still = path.join(folder, "still");
  fs.mkdirSync(still);
  const cut = spawnSync("ffmpeg", ["-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(folder, "list.txt"), "-vf", `fps=${FPS},scale=${OUTPUT_WIDTH}:-2:flags=lanczos`, path.join(still, "%05d.png")], { stdio: "inherit" });
  if (cut.status !== 0) continue;
  const stills = fs.readdirSync(still).sort().map((file) => path.join(still, file));
  const target = path.join(media, `${name}.webp`);
  spawnSync("img2webp", ["-loop", "0", "-mixed", "-kmin", "3", "-kmax", "25", "-d", String(1000 / FPS), "-q", "88", "-m", "4", ...stills.slice(0, -1), "-d", "1800", stills.at(-1), "-o", target], { stdio: ["ignore", "ignore", "inherit"], maxBuffer: 1 << 28 });
  console.log(`${path.relative(ROOT, target)}  ${(fs.statSync(target).size / 1048576).toFixed(1)} MB, ${(stills.length / FPS).toFixed(1)}s`);
}
fs.rmSync(work, { recursive: true, force: true });
