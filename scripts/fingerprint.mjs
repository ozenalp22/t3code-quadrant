import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";

/** Changes when something that affects a build does, so a failed build is not repeated for nothing. */
export function fingerprint() {
  const parts = ["src", "patches", "scripts", "updater"].map((folder) => `HEAD:${folder}`);
  const result = spawnSync("git", ["rev-parse", ...parts], {
    cwd: path.resolve(import.meta.dirname, ".."),
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(result.stderr);
  return createHash("sha256").update(result.stdout).digest("hex").slice(0, 16);
}
