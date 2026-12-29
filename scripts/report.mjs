#!/usr/bin/env node
// After a build: keeps one open issue per channel while Quadrant does not fit T3 Code, and closes it after.
//   node scripts/report.mjs <version> <success|failure>
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { fingerprint } from "./fingerprint.mjs";

const [version, outcome] = process.argv.slice(2);
const REPO = process.env.GITHUB_REPOSITORY;
const run = `${process.env.GITHUB_SERVER_URL}/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID}`;
const channel = version.includes("-nightly.") ? "nightly" : "stable";
const title = `Quadrant needs an update for T3 Code ${channel}`;

function gh(args, input) {
  const result = spawnSync("gh", args, { encoding: "utf8", input });
  if (result.status !== 0) throw new Error(`gh ${args.join(" ")}\n${result.stderr}`);
  return result.stdout;
}
const open = JSON.parse(gh(["issue", "list", "-R", REPO, "--label", "needs-porting", "--state", "open", "--json", "number,title"])).find((issue) => issue.title === title);

if (outcome === "success") {
  if (open) gh(["issue", "close", String(open.number), "-R", REPO, "--comment", `Fits again since T3 Code ${version}. [Build](${run})`]);
} else {
  const file = path.resolve(import.meta.dirname, "../out", version, "failure.txt");
  const reason = fs.existsSync(file) ? fs.readFileSync(file, "utf8").slice(0, 12_000) : "The build stopped before it could say why.";
  const body = [
    `**T3 Code ${version}** does not work with Quadrant yet. People on it see T3 Code's own interface until it does.`,
    "",
    `[Full log](${run})`,
    "",
    // Longer than any fence in the output, so the output cannot end it.
    "``````text",
    reason.replaceAll("``````", "'''"),
    "``````",
    "",
    "How to fix it: [MAINTAINING.md](../blob/main/MAINTAINING.md)",
    "",
    `<!-- ${version}@${fingerprint()} -->`,
  ].join("\n");
  if (open) gh(["issue", "comment", String(open.number), "-R", REPO, "--body-file", "-"], body);
  else {
    gh(["label", "create", "needs-porting", "-R", REPO, "--color", "D93F0B", "--description", "Quadrant does not fit a T3 Code version", "--force"]);
    gh(["issue", "create", "-R", REPO, "--title", title, "--label", "needs-porting", "--body-file", "-"], body);
  }
}
