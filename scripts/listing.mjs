#!/usr/bin/env node
// Writes swapui/: each patch with Quadrant's own files in it, for swapui.com, which builds from patches alone.
//   node scripts/listing.mjs            the workflow runs it after every release
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const target = path.join(ROOT, "swapui");
const isTest = (name) => /\.(test|e2e)\.tsx?$/.test(name);

const added = fs
  .readdirSync(path.join(ROOT, "src"), { recursive: true })
  .map((name) => name.split(path.sep).join("/"))
  .filter((name) => /^(apps|packages)\//.test(name) && !isTest(name) && fs.statSync(path.join(ROOT, "src", name)).isFile())
  .sort()
  .map((name) => {
    const text = fs.readFileSync(path.join(ROOT, "src", name), "utf8");
    if (!text.endsWith("\n")) throw new Error(`${name} does not end with a new line`);
    const lines = text.slice(0, -1).split("\n");
    return `diff --git a/${name} b/${name}\nnew file mode 100644\n--- /dev/null\n+++ b/${name}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}\n`).join("")}`;
  })
  .join("");

fs.mkdirSync(target, { recursive: true });
const patches = fs.readdirSync(path.join(ROOT, "patches")).filter((name) => name.endsWith(".patch"));
for (const name of fs.readdirSync(target)) if (name.endsWith(".patch") && !patches.includes(name)) fs.rmSync(path.join(target, name));
for (const name of patches) {
  const edits = fs
    .readFileSync(path.join(ROOT, "patches", name), "utf8")
    .split(/^(?=diff --git )/m)
    .filter((part) => !isTest(part.slice(0, part.indexOf("\n")).split(" b/").at(-1)));
  fs.writeFileSync(path.join(target, name), edits.join("") + added);
}
console.log(`swapui/: ${patches.join(", ")}`);
