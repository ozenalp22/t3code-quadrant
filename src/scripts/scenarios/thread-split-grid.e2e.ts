/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test("Threads from two projects fill a 2x2 grid by dragging", WEB, async ({ t3, app, browser }) => {
  const alpha = await t3.project("alpha", { "a.txt": "alpha" });
  const beta = await t3.project("beta", { "b.txt": "beta" });
  const one = await t3.thread({ project: alpha, title: "Alpha one", messages: ["one"] });
  const two = await t3.thread({ project: alpha, title: "Alpha two", messages: ["two"] });
  const three = await t3.thread({ project: beta, title: "Beta three", messages: ["three"] });
  const four = await t3.thread({ project: beta, title: "Beta four", messages: ["four"] });
  await t3.open(one);

  const row = (thread: { threadId: string }) =>
    browser.locator(`[data-sidebar-row$=":${thread.threadId}"]`);
  const paneOf = (thread: { threadId: string }) =>
    browser.locator(`[data-split-pane$=":${thread.threadId}"]`);
  const drag = async (
    thread: { threadId: string },
    onto: { threadId: string },
    fx: number,
    fy: number,
    shot: string,
  ) => {
    const from = (await row(thread).boundingBox())!;
    const pane = (await paneOf(onto).boundingBox())!;
    const to = { x: pane.x + pane.width * fx, y: pane.y + pane.height * fy };
    await browser.mouse.move(from.x + 40, from.y + from.height / 2);
    await browser.mouse.down();
    await browser.mouse.move(from.x + 60, from.y + from.height / 2 + 4);
    await browser.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
    await browser.mouse.move(to.x, to.y);
    await app.screenshot(shot);
    await browser.mouse.up();
  };
  // Every pane's title and rounded place on the grid, in screen order.
  const layout = () =>
    browser.evaluate(() => {
      const grid = document.querySelector("[data-thread-split-main]")!.getBoundingClientRect();
      return [...document.querySelectorAll("[data-split-pane]")]
        .map((pane) => {
          const box = pane.getBoundingClientRect();
          const part = (value: number, size: number) => Math.round((value / size) * 2);
          const title = pane.querySelector("[data-split-pane-header]")?.textContent ?? "alone";
          return `${part(box.top - grid.top, grid.height)}${part(box.left - grid.left, grid.width)}${part(box.width, grid.width)}${part(box.height, grid.height)} ${title}`;
        })
        .sort()
        .join(" | ");
    });
  const active = () =>
    browser.evaluate(
      () => document.querySelector('[data-split-pane-header="active"]')?.textContent ?? "none",
    );

  await row(four).waitFor();
  await paneOf(one).waitFor();
  await drag(two, one, 0.9, 0.4, "1-drag-right-edge");
  await paneOf(two).waitFor();
  await drag(three, two, 0.5, 0.15, "2-drag-top-of-right-pane");
  await paneOf(three).waitFor();
  await app.screenshot("3-three-panes");
  await drag(four, one, 0.5, 0.2, "4-drag-top-of-left-pane");
  await paneOf(four).waitFor();
  await app.screenshot("5-grid");
  expect(await layout()).toBe(
    "0011 betaBeta four | 0111 betaBeta three | 1011 alphaAlpha one | 1111 alphaAlpha two",
  );

  // The sidebar maps each thread to its pane.
  const place = (thread: { threadId: string }) =>
    browser.evaluate(
      (id) =>
        document
          .querySelector(`[data-sidebar-row$=":${id}"] [data-split-place]`)
          ?.getAttribute("data-split-place") ?? "none",
      thread.threadId,
    );
  const places = async () => {
    const all: string[] = [];
    for (const thread of [one, two, three, four]) all.push(await place(thread));
    return all.join(" ");
  };
  expect(await places()).toBe("0111 1111 1011 0011");

  // Trading places keeps four panes.
  await drag(four, two, 0.5, 0.3, "6-swap");
  expect(await layout()).toBe(
    "0011 alphaAlpha two | 0111 betaBeta three | 1011 alphaAlpha one | 1111 betaBeta four",
  );

  // A pane's own terminal button makes it active in place.
  await browser
    .locator(`[data-split-pane$=":${three.threadId}"] [aria-label="Open terminal"]`)
    .tap();
  await browser.locator("[data-thread-terminal-drawer]").waitFor();
  await app.screenshot("7-terminal");
  expect(await active()).toBe("betaBeta three");

  const toggles = browser.locator('[aria-label="Toggle terminal drawer"]');
  await toggles.first().tap();
  await browser.locator("[data-thread-terminal-drawer]").waitFor({ state: "hidden" });

  await browser
    .locator(`[data-split-pane$=":${one.threadId}"] [aria-label="Open right panel"]`)
    .tap();
  await browser.locator("[data-right-panel-tabbar]").waitFor();
  await app.screenshot("8-right-panel");
  expect(await active()).toBe("alphaAlpha one");
  await browser.locator('[aria-label="Toggle right panel"]').first().tap();
  await browser.locator("[data-right-panel-tabbar]").waitFor({ state: "hidden" });

  await browser.locator('[aria-label="Toggle thread details panel"]').first().tap();
  await browser.locator("[data-thread-details-panel]").waitFor();
  await app.screenshot("9-details");
  await browser.keyboard.press("Escape");

  await browser.locator(`[data-split-pane$=":${two.threadId}"] [aria-label="Close"]`).tap();
  expect(await places()).toBe("0012 none 1011 1111");
  await browser.reload();
  await paneOf(four).waitFor();
  expect((await layout()).split(" | ").length).toBe(3);

  // A plain click shows the thread in the active pane.
  await row(two).tap();
  await paneOf(two).waitFor();
  await app.screenshot("10-click-replaces");
  expect((await layout()).split(" | ").length).toBe(3);

  // The app starts on its first page, and brings back the split that was open when it closed.
  const before = await layout();
  await t3.open();
  await paneOf(two).waitFor();
  await browser.locator('[data-split-pane] [contenteditable="true"]').first().waitFor();
  expect(await layout()).toBe(before);
  await app.screenshot("11-after-restart");

  // The first page can open its empty draft late. It must not take the split's place.
  await browser.evaluate(() => {
    history.replaceState(null, "", "/");
    dispatchEvent(new PopStateEvent("popstate"));
    return null;
  });
  await browser.waitForURL(new RegExp(encodeURIComponent(two.threadId)));
  await paneOf(two).waitFor();
  expect(await layout()).toBe(before);

  // Without a split on screen, it starts as T3 Code does.
  const group = (await browser.locator("[data-sidebar-split-group]").boundingBox())!;
  await browser.mouse.move(group.x + 60, group.y + 24);
  await browser.locator('[data-sidebar-split-group] [aria-label="Exit split view"]').tap();
  await browser.locator("[data-sidebar-split-group]").waitFor({ state: "detached" });
  await t3.open();
  await browser.locator('[data-workspace-area="composer"] [contenteditable="true"]').waitFor();
  expect(await browser.evaluate(() => location.pathname.startsWith("/draft/"))).toBe(true);
  expect(await browser.locator("[data-split-pane-header]").count()).toBe(0);
});
