<p align="center">
  <img src="brand/icon.png" alt="" width="84">
</p>

<h1 align="center">t3code-quadrant</h1>

<p align="center">
  <b>See up to four T3 Code threads at once.</b><br>
  You keep the <a href="https://t3.codes">T3 Code</a> app you have. This is a frontend you switch on, and off, from its own menu.<br>
  Unofficial, free and open source. It keeps itself up to date.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#what-you-can-do">What you can do</a> ·
  <a href="#shortcuts">Shortcuts</a> ·
  <a href="#performance">Performance</a> ·
  <a href="#updates">Updates</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#questions">Questions</a>
</p>

<p align="center">
  <img src="media/hero.webp" alt="Four agents working at the same time in four panes, each on a different project" width="100%">
</p>

> [!NOTE]
> t3code-quadrant (Quadrant for short) is a community project. It is based on T3 Code's open source code, and it is not affiliated with, endorsed by or maintained by T3 Tools, Inc. Your T3 Code app is not modified: Quadrant loads through T3 Code's own **View → Use Custom Frontend…** menu. The T3 Code name and logo you see in the app belong to T3 Tools, Inc.

## What you can do

### Drag threads side by side

Drop a thread near the edge of a pane to split it, or in the middle to replace it. The highlight shows where it will land. Two, three or four threads tile by themselves, from any mix of projects and machines.

![Dragging three threads from the sidebar, one after another, into a grid of four](media/tile.webp)

### Arrange it your way

Move a pane by its header. Drag the line between two panes to resize only those two. Your layout is still there after a restart.

![Swapping two panes, then giving each row its own widths](media/arrange.webp)

### Stay on the keyboard

Jump between panes, move them, zoom into one and close it. The outline always shows where your typing goes.

![Moving between panes with the arrow keys, zooming in and out, and closing a pane](media/keyboard.webp)

### Start a thread without losing your place

A new thread gets its own pane beside the ones you have open.

![Pressing Command N opens a new thread in a third pane](media/new-thread.webp)

### Find your panes in the sidebar

Everything you have open is grouped at the top. The small grid icon shows which pane a thread is in, and brings you back to your split from anywhere.

![Choosing panes from the Split view group, then dragging one to another place](media/sidebar.webp)

### Terminal and side panel that follow you

Click a pane to make it the active one: its thread details, terminal and side panel come with it, so commands run in the right project.

![Opening the terminal from one pane and the side panel from another](media/terminal.webp)

## Install

You need a Mac with the [T3 Code](https://t3.codes) desktop app, Stable or Nightly. Nothing else: no Node, no build.

**1. Run this in Terminal.**

```sh
curl -fsSL https://raw.githubusercontent.com/ozenalp22/t3code-quadrant/main/install.sh | sh
```

Or paste this into any T3 Code thread, and your agent does it:

```text
Install t3code-quadrant for me: https://github.com/ozenalp22/t3code-quadrant

Read install.sh and updater/quadrant.mjs first and tell me in a few lines
what they do. Ask me before you run anything. When it is done, give me the
folder it printed and the clicks that are left.
```

**2. In T3 Code, choose View → Use Custom Frontend…**, paste the folder it gives you (it is already on your clipboard), and choose **Trust and Use**. You do this once.

> [!IMPORTANT]
> A custom frontend can do what T3 Code can: read your conversations, reach your connected machines and run commands. Only install one from someone you trust. You can read all of Quadrant's code first: [`src`](src) is the split view, [`patches`](patches) is where it plugs into T3 Code, and [`install.sh`](install.sh) and [`updater`](updater/quadrant.mjs) are what runs on your Mac.

<details>
<summary><b>Windows and Linux</b></summary>

<br>

The automatic updates are for Mac only so far, and Quadrant is not tested on Windows or Linux.

1. Open **About T3 Code** and note your version.
2. Find the [release](https://github.com/ozenalp22/t3code-quadrant/releases) with that version, and download its `.tar.gz` file.
3. Unpack it, choose **View → Use Custom Frontend…** (press Alt to see the menu) and pick the `frontend` folder inside.

Do this again whenever T3 Code updates.

</details>

## Shortcuts

| Mac | Windows and Linux | |
| --- | --- | --- |
| <kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>arrow</kbd> | <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>arrow</kbd> | Go to the pane on that side |
| <kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>⇧</kbd> <kbd>arrow</kbd> | <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>arrow</kbd> | Swap with the pane on that side |
| <kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>Z</kbd> | <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Z</kbd> | Zoom the pane, or go back |
| <kbd>⌘</kbd> <kbd>\</kbd> | <kbd>Ctrl</kbd> <kbd>\</kbd> | Close the pane |

<kbd>⌥</kbd>-click a thread in the sidebar to add it to the split. Double-click a pane's header to zoom it. Double-click a line between panes to even them out, or hold <kbd>⇧</kbd> while dragging it to move the whole line. A shortcut you gave to something else in Settings keeps that job.

## Performance

**With one pane, Quadrant costs about the same as T3 Code's own interface.** Watching four agents at once costs more, because four chats are drawn instead of one. On a fast display that difference is larger.

Four agents were working in every test. T3 Code's own interface shows one of those threads at a time.

| 60 Hz display | T3 Code's own | Quadrant, 1 pane | Quadrant, 4 panes |
| --- | --- | --- | --- |
| CPU | 32% (28–36) | 33% (30–33) | 42% (42–44) |
| Memory, window | 268 MB (257–272) | 266 MB (185–273) | 326 MB (324–329) |
| Typing delay, typical | 32 ms | 32 ms | 32 ms |
| Typing delay, slowest 5% | 48 ms (40–48) | 48 ms (40–48) | 48 ms (48–56) |

| 240 Hz, 6K display | T3 Code's own | Quadrant, 1 pane | Quadrant, 4 panes |
| --- | --- | --- | --- |
| CPU | 51% (49–58) | 49% (47–53) | 90% (83–97) |
| Memory, window | 276 MB (187–303) | 302 MB (291–302) | 423 MB (422–424) |
| Typing delay, typical | 16 ms or less | 16 ms or less | 16 ms or less |
| Typing delay, slowest 5% | 24 ms (16–24) | 24 ms (16–24) | 40 ms (32–48) |

Each number is the median of three runs, with the lowest and highest in brackets. 100% CPU is one core.

<details>
<summary><b>How this was measured</b></summary>

<br>

- **The same installed app every time**: T3 Code 0.1.19-nightly.20261229.6965 on an Apple M4 Mac with 32 GB of memory and macOS 27.3.1. Only the interface changed. The order was reversed every other round.
- **The same work every time**: four threads, each streaming the same answers and tool calls from T3 Code's replay agent, at about 25 words a second. Real agents and longer threads will give other numbers.
- **CPU** is the app's window, graphics, server and main processes together, over 12 seconds. The agents are not counted. While also typing, four panes used 113% on the 240 Hz display, against 55% for T3 Code's own interface.
- **Typing delay** is the time from a key press until the screen shows it, as the browser reports it, while all four agents work.
- **Windows** were 1900 × 1150 on the 60 Hz display and 2500 × 1400 on the 240 Hz one.

The raw results are in [`scripts/bench/results`](scripts/bench/results). To run it on your own Mac, which opens and closes T3 Code windows for about six minutes:

```sh
node scripts/build.mjs <T3 Code version>
node scripts/bench/bench.mjs "/Applications/T3 Code (Nightly).app" <T3 Code version>
```

</details>

**To use less**, zoom into one pane with <kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>Z</kbd>. The other agents keep working.

## Updates

T3 Code updates often, and an interface made for one version can break on the next. So every version gets its own build of Quadrant.

- **GitHub checks for new T3 Code versions every hour**, both Stable and Nightly. It builds Quadrant for them, runs the tests, and tries the result in the real T3 Code app. Only a build that passes everything is published.
- **Your Mac gets the build for the exact version you have.** When T3 Code updates, Quadrant follows by itself within a minute or two and the window reloads. Switching between Stable and Nightly works too.
- **If there is no build yet, you see T3 Code's own interface** instead of a broken one. Quadrant comes back when its build is ready.
- **When T3 Code changes something Quadrant relies on, a coding agent adapts it.** Its work has to pass the same checks before anyone gets it.

```sh
~/.quadrant/quadrant status       # what you have now
~/.quadrant/quadrant update       # check now
~/.quadrant/quadrant auto off     # stop updating by itself
```

## Privacy

Quadrant collects nothing. There is no account, no analytics and no server of ours.

- **The split view makes no network requests of its own.** It saves your layout on your computer, as the IDs of the threads in it.
- **The updater only downloads from this repository's releases on GitHub.** GitHub sees what it sees for any download: your IP address and the file. We see GitHub's total download counts.
- **Every download is checked** against its published checksum before it is used. Each one is also signed by GitHub as built here, which you can check with `gh attestation verify <file> -R ozenalp22/t3code-quadrant`.
- **T3 Code's own telemetry is separate**, and Quadrant does not change it. You find it in **Settings → General → Privacy & telemetry**.

The recordings above use made-up projects and T3 Code's replay agent.

## Questions

<details>
<summary><b>How do I go back to the normal interface?</b></summary>

<br>

Choose **View → Restore Bundled Frontend** in T3 Code. It works even if the window looks broken. Your threads are not affected.

</details>

<details>
<summary><b>How do I remove it?</b></summary>

<br>

Choose **View → Restore Bundled Frontend**, then run `~/.quadrant/quadrant uninstall`. That removes its folder and its automatic updates.

</details>

<details>
<summary><b>I see T3 Code's normal interface instead of Quadrant.</b></summary>

<br>

Your T3 Code version has no Quadrant build yet. It usually needs a while after a T3 Code release. If a T3 Code change needs work on our side, there is an [open issue](https://github.com/ozenalp22/t3code-quadrant/issues?q=is%3Aissue+is%3Aopen+label%3Aneeds-porting) for it. `~/.quadrant/quadrant status` shows what you have.

</details>

<details>
<summary><b>Some panes disappear when I open the terminal.</b></summary>

<br>

There was no room for all of them. They come back when you close it. On a small screen, zooming one pane often works better.

</details>

<details>
<summary><b>Why four panes at most?</b></summary>

<br>

More than four are too small to read on most screens.

</details>

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/ozenalp22/t3code-quadrant/issues). [MAINTAINING.md](MAINTAINING.md) explains how the repository works and how to build it.

## Credits

- [T3 Code](https://github.com/pingdotgg/t3code) by T3 Tools, Inc., MIT licensed. Quadrant's builds are based on it.
- The split view started from [mo7lish's proposal](https://github.com/pingdotgg/t3code/pull/65037) to T3 Code.
- The updater borrows ideas from [refurnish](https://github.com/maria-rcks/refurnish) by maria-rcks.

[MIT license](LICENSE)
