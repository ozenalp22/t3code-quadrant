/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Split panes move by their header and resize by their divider",
  WEB,
  async ({ t3, app, browser }) => {
    const project = await t3.project("demo", { "a.txt": "a" });
    const a = await t3.thread({ project, title: "Aa", messages: ["one"] });
    const b = await t3.thread({ project, title: "Bb", messages: ["two"] });
    const c = await t3.thread({ project, title: "Cc", messages: ["three"] });
    const d = await t3.thread({ project, title: "Dd", messages: ["four"] });
    await t3.open(a);
    type Thread = { threadId: string };
    const paneSelector = (thread: Thread) => `[data-split-pane$=":${thread.threadId}"]`;
    const pane = (thread: Thread) => browser.locator(paneSelector(thread));
    const drag = async (from: string, to: { x: number; y: number }, shot?: string) => {
      const box = (await browser.locator(from).boundingBox())!;
      const start = {
        x: box.x + Math.min(30, box.width / 2),
        y: box.y + (box.height > 100 ? 100 : box.height / 2),
      };
      await browser.mouse.move(start.x, start.y);
      await browser.mouse.down();
      await browser.mouse.move(start.x + 8, start.y + 8);
      await browser.mouse.move((start.x + to.x) / 2, (start.y + to.y) / 2);
      await browser.mouse.move(to.x, to.y);
      if (shot) await app.screenshot(shot);
      await browser.mouse.up();
    };
    const inPane = async (thread: Thread, fx: number, fy: number) => {
      const box = (await pane(thread).boundingBox())!;
      return { x: box.x + box.width * fx, y: box.y + box.height * fy };
    };
    const header = (thread: Thread) =>
      `${paneSelector(thread)} [data-split-pane-header] > :first-child`;
    const row = (thread: Thread) => `[data-sidebar-row$=":${thread.threadId}"]`;
    // Each pane as title, left, top, width and height in percent of the grid.
    const layout = () =>
      browser.evaluate(() => {
        const grid = document.querySelector("[data-thread-split-main]")!.getBoundingClientRect();
        const share = (value: number, size: number) => Math.round((value / size) * 20) * 5;
        return [...document.querySelectorAll("[data-split-pane]")]
          .map((element) => {
            const box = element.getBoundingClientRect();
            const title = element.querySelector("[data-split-pane-header]")!.textContent!.slice(-2);
            return `${title} ${share(box.left - grid.left, grid.width)},${share(box.top - grid.top, grid.height)} ${share(box.width, grid.width)}x${share(box.height, grid.height)}`;
          })
          .sort()
          .join(" | ");
      });

    await browser.locator(row(c)).waitFor();
    await drag(row(b), await inPane(a, 0.95, 0.4));
    await pane(b).waitFor();
    expect(await layout()).toBe("Aa 0,0 50x100 | Bb 50,0 50x100");

    // An idle pane moves below, over the message box, then the active one goes back to the left.
    await drag(header(b), await inPane(a, 0.5, 0.95), "move-below");
    expect(await layout()).toBe("Aa 0,0 100x50 | Bb 0,50 100x50");
    await drag(header(a), await inPane(b, 0.03, 0.5));
    expect(await layout()).toBe("Aa 0,0 50x100 | Bb 50,0 50x100");

    await drag(row(c), await inPane(b, 0.5, 0.9 - 0.75));
    await pane(c).waitFor();
    expect(await layout()).toBe("Aa 0,0 50x100 | Bb 50,50 50x50 | Cc 50,0 50x50");
    await drag(header(c), await inPane(a, 0.5, 0.5), "swap");
    expect(await layout()).toBe("Aa 50,0 50x50 | Bb 50,50 50x50 | Cc 0,0 50x100");

    const grid = (await browser.locator("[data-thread-split-main]").boundingBox())!;
    await drag('[data-split-divider="column"]', { x: grid.x + grid.width * 0.35, y: grid.y + 200 });
    await drag('[data-split-divider="row"]', {
      x: grid.x + grid.width * 0.7,
      y: grid.y + grid.height * 0.6,
    });
    await app.screenshot("resized");
    const resized = "Aa 35,0 65x60 | Bb 35,60 65x40 | Cc 0,0 35x100";
    expect(await layout()).toBe(resized);
    await browser.reload();
    await pane(b).waitFor();
    await browser.locator('[data-split-divider="column"]').waitFor();
    expect(await layout()).toBe(resized);

    // It stops at a usable width, and a double click evens it out.
    await drag('[data-split-divider="column"]', { x: grid.x + 5, y: grid.y + 200 });
    const narrow = (await pane(c).boundingBox())!;
    expect(Math.round(narrow.width)).toBe(280);
    await browser.locator('[data-split-divider="column"]').dblclick();
    expect(await layout()).toBe("Aa 50,0 50x60 | Bb 50,60 50x40 | Cc 0,0 50x100");

    // Four panes: each part of a line moves only the two panes beside it.
    await browser.locator('[data-split-divider="row"]').dblclick();
    await drag(row(d), await inPane(c, 0.5, 0.15));
    await pane(d).waitFor();
    expect(await layout()).toBe("Aa 50,0 50x50 | Bb 50,50 50x50 | Cc 0,50 50x50 | Dd 0,0 50x50");
    const divider = (axis: string, part: string) =>
      `[data-split-divider="${axis}"][data-split-divider-part="${part}"]`;
    await drag(divider("column", "0"), { x: grid.x + grid.width * 0.35, y: grid.y + 100 });
    expect(await layout()).toBe("Aa 35,0 65x50 | Bb 50,50 50x50 | Cc 0,50 50x50 | Dd 0,0 35x50");
    const lower = { y: grid.y + grid.height * 0.75 };
    await drag(divider("column", "1"), { x: grid.x + grid.width * 0.7, ...lower });
    await app.screenshot("independent-rows");
    expect(await layout()).toBe("Aa 35,0 65x50 | Bb 70,50 30x50 | Cc 0,50 70x50 | Dd 0,0 35x50");
    // The line between two uneven rows is one piece.
    await drag(divider("row", "01"), { x: grid.x + 60, y: grid.y + grid.height * 0.6 });
    expect(await layout()).toBe("Aa 35,0 65x60 | Bb 70,60 30x40 | Cc 0,60 70x40 | Dd 0,0 35x60");
    await browser.reload();
    await browser.locator(divider("row", "01")).waitFor();
    expect(await layout()).toBe("Aa 35,0 65x60 | Bb 70,60 30x40 | Cc 0,60 70x40 | Dd 0,0 35x60");

    // Bringing the rows back in line frees the columns.
    await drag(divider("column", "1"), { x: grid.x + grid.width * 0.36, ...lower });
    await drag(divider("row", "1"), {
      x: grid.x + grid.width * 0.8,
      y: grid.y + grid.height * 0.4,
    });
    await app.screenshot("independent-columns");
    expect(await layout()).toBe("Aa 35,0 65x40 | Bb 35,40 65x60 | Cc 0,60 35x40 | Dd 0,0 35x60");
  },
);
