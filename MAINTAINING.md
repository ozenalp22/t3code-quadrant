# Maintaining t3code-quadrant

## How it fits together

| Folder | What it is |
| --- | --- |
| `src/` | Quadrant's own files, at the paths they get in T3 Code's source |
| `patches/` | The small edits to T3 Code's own files, one patch per version that needed a new one |
| `brand/` | The project's icon, for the README. T3 Code's own logo and icons stay as they are in the build |
| `updater/`, `install.sh` | What runs on people's Macs |
| `scripts/` | Builds, tests and publishes |
| `swapui/`, `frontend.json`, `demo.js` | The listing on swapui.com. After a change to `src/` or `patches/`, run `node scripts/listing.mjs` |
| `t3/` | The listing on t3extensions.com. The workflow writes it |
| `blocked.json` | Versions never to publish by themselves |
| `supported.json` | The newest versions with a build. The workflow writes it |

A build takes T3 Code's source at one version, copies in `src/` and applies the nearest patch. A patch made for one version usually fits the next ones, because it is applied as a three-way merge.

## What happens by itself

`.github/workflows/build.yml` runs every hour. It builds the newest Stable and Nightly that have no release here. A build has to pass types and lint, T3 Code's tests around our edits, four walkthroughs in a browser, and a run in the real, signed T3 Code app. Then it is published as `v<version>`, named the way T3 Code names its own releases.

When one fails, it opens an issue labelled `needs-porting` with the reason. People on that version see T3 Code's own interface until it is fixed. Each new Nightly is tried again, and the issue closes itself when one fits.

If the machine is the problem, such as a download that failed, the same version is tried again every hour. No agent starts for that. An issue about it that stays open for a day means the workflow itself needs work.

### Repairs by a coding agent

A failed build also starts `.github/workflows/repair.yml`. Claude Code gets the source and the reason, and adapts Quadrant. It has three attempts, each with the output of the last one. If a repair passes every check, it is committed and published like any other build. If none does, the issue says so and waits for you.

- **To turn it on**, run `claude setup-token` and save the token with `gh secret set CLAUDE_CODE_OAUTH_TOKEN`. It uses your Claude plan's limits. Without the secret, nothing is repaired.
- **The agent only reads and edits.** T3 Code's code runs in a second job, which has no key and cannot publish. A repair that touches a test, a script or the updater is refused.
- **To try it**, start `build.yml` on a branch where something does not fit. The repair is committed to that branch, and only `main` publishes.
- **You can run it yourself:** `node scripts/repair.mjs <version> --log out/<version>/failure.txt`.

## Taking a release back

Add its version to `blocked.json`, push, then delete the release. People on it get T3 Code's own interface within the hour. A push that fixes the problem can remove the version again.

A push to `main` that changes the interface builds the newest Stable and Nightly again. People get it within the hour.

## When a version stops fitting

You need Node 24, pnpm and git.

**If the patch conflicts**, move it to the new version:

```sh
node scripts/patch.mjs 0.1.20-nightly.20270104.7010          # marks the conflicts in work/patch-…
# resolve them there
node scripts/patch.mjs 0.1.20-nightly.20270104.7010 --save   # writes patches/ and src/
```

**If it applies but a check fails**, fix the file in `src/`, or in `work/patch-…` for an edit to one of T3 Code's files.

Then check it, and push:

```sh
node scripts/build.mjs 0.1.20-nightly.20270104.7010 --app "/Applications/T3 Code (Nightly).app"
```

This works well as a task for a coding agent: give it the issue and this file.

Stable and Nightly can need different patches. Keep the old ones while Stable uses them, and delete patches older than the current Stable.

## Keeping it easy to maintain

- Put new code in `src/`. Every line in a patch is a line T3 Code can break.
- A build must never be published by hand. The checks are what lets it reach people unattended.
- The jobs that run T3 Code's code can only read, and have no keys. Publishing is a separate job.

## Recording the README's animations

```sh
node scripts/build.mjs 0.1.18 --quick
node scripts/demo/record.mjs 0.1.18           # or only some: … 0.1.18 hero tile
```

Needs `ffmpeg` and `img2webp` (`brew install ffmpeg webp`). Conversations are in `scripts/demo/conversations.mjs`.
