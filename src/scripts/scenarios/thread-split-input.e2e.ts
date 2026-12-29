/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "A split pane sends and opens the terminal for its own thread",
  WEB,
  async ({ t3, app, browser }) => {
    const alpha = await t3.project("alpha", { "a.txt": "alpha" });
    const beta = await t3.project("beta", { "b.txt": "beta" });
    const one = await t3.thread({ project: alpha, title: "Alpha one", messages: ["one"] });
    const two = await t3.thread({ project: beta, title: "Beta two", messages: ["two"] });
    await t3.open(one);
    const active = () =>
      browser.evaluate(
        () => document.querySelector('[data-split-pane-header="active"]')?.textContent ?? "none",
      );

    const row = browser.locator(`[data-sidebar-row$=":${two.threadId}"]`);
    await row.waitFor();
    const box = (await row.boundingBox())!;
    await browser.keyboard.down("Alt");
    await browser.mouse.move(box.x + 60, box.y + box.height / 2);
    await browser.mouse.down();
    await browser.mouse.up();
    await browser.keyboard.up("Alt");
    const pane = `[data-split-pane$=":${two.threadId}"]`;
    await browser.locator(pane).waitFor();
    expect(await active()).toBe("alphaAlpha one");

    const editor = browser.locator(
      `${pane} [data-workspace-area="composer"] [contenteditable="true"]`,
    );
    await editor.waitFor();
    // Writing in a pane makes it the active one, so its thread details show in it.
    await editor.tap();
    await browser.locator(`${pane} [data-split-pane-header="active"]`).waitFor();
    await browser.keyboard.type("sent from the second pane");
    await browser.keyboard.press("Enter");
    await browser.locator(`${pane} :text("sent from the second pane")`).first().waitFor();
    await app.screenshot("sent-from-pane");
    expect(await active()).toBe("betaBeta two");
    const elsewhere = await browser.evaluate(
      (id) =>
        [...document.querySelectorAll<HTMLElement>("[data-split-pane]")]
          .filter((element) => !element.dataset.splitPane!.endsWith(`:${id}`))
          .some((element) => element.textContent!.includes("sent from the second pane")),
      two.threadId,
    );
    expect(elsewhere).toBe(false);

    await editor.tap();
    await browser.keyboard.press("Meta+j");
    await browser.locator("[data-thread-terminal-drawer]").waitFor();
    await app.screenshot("terminal-from-shortcut");
    expect(await active()).toBe("betaBeta two");

    // The sidebar groups the split, and leads back to it from an unrelated thread.
    const group = () =>
      browser.evaluate(() =>
        [...document.querySelectorAll("[data-split-row]")]
          .map((element) => element.getAttribute("data-split-row-label"))
          .join(" | "),
      );
    const panes = () => browser.locator("[data-split-pane]").count();
    expect(await group()).toBe("alpha / Alpha one | beta / Beta two");
    const three = await t3.thread({ project: beta, title: "Beta three", messages: ["three"] });
    await t3.open(three);
    await browser.locator(`[data-split-pane$=":${three.threadId}"]`).waitFor();
    expect(await panes()).toBe(1);
    expect(await group()).toBe("alpha / Alpha one | beta / Beta two");
    await app.screenshot("group-from-elsewhere");
    await browser.locator(`[data-split-row$=":${one.threadId}"] button`).first().tap();
    await browser.locator(pane).waitFor();
    expect(await panes()).toBe(2);
    expect(await active()).toBe("alphaAlpha one");

    // Closing the open one leaves the other alone, without a group.
    const openRow = `[data-split-row$=":${one.threadId}"]`;
    const rowBox = (await browser.locator(openRow).boundingBox())!;
    await browser.mouse.move(rowBox.x + 20, rowBox.y + 10);
    await browser.locator(`${openRow} [aria-label="Close"]`).tap();
    await browser.locator(`[data-split-pane$=":${one.threadId}"]`).waitFor({ state: "hidden" });
    expect(await panes()).toBe(1);
    expect(await group()).toBe("");
  },
);
