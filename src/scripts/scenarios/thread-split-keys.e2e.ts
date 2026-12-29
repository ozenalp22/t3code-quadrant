/// <reference lib="dom" />
import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "Split panes take new threads, zoom and follow the keyboard",
  WEB,
  async ({ t3, app, browser }) => {
    const project = await t3.project("demo", { "a.txt": "a" });
    const a = await t3.thread({ project, title: "Aa", messages: ["one"] });
    const b = await t3.thread({ project, title: "Bb", messages: ["two"] });
    await t3.open(a);
    type Thread = { threadId: string };
    const pane = (thread: Thread) => `[data-split-pane$=":${thread.threadId}"]`;
    const composer = (within: string) =>
      `${within} [data-workspace-area="composer"] [contenteditable="true"]`;
    const activePane = '[data-split-pane]:has([data-split-pane-header="active"])';
    // Titles from left to right, top to bottom, with the pane that has the keyboard marked.
    const layout = () =>
      browser.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("[data-split-pane]")]
          .map((element) => {
            const box = element.getBoundingClientRect();
            const header = element.querySelector("[data-split-pane-header]");
            const mark = element.contains(document.activeElement) ? "*" : "";
            return {
              order: Math.round(box.top) * 10_000 + Math.round(box.left),
              text: `${header?.textContent?.replace("demo", "") ?? "alone"}${mark}`,
            };
          })
          .sort((x, y) => x.order - y.order)
          .map((entry) => entry.text)
          .join(" | "),
      );
    // The pane that takes the keyboard becomes the active one, which builds its chat again.
    const settles = async (expected: string) => {
      const title = expected.split(" | ").find((entry) => entry.endsWith("*"))!;
      await browser
        .locator(
          `[data-split-pane]:focus-within [data-split-pane-header="active"]:has-text("${title.replace("*", "")}")`,
        )
        .waitFor();
      expect(await layout()).toBe(expected);
    };
    const row = browser.locator(`[data-sidebar-row$=":${b.threadId}"]`);
    await row.waitFor();
    const box = (await row.boundingBox())!;
    await browser.keyboard.down("Alt");
    await browser.mouse.move(box.x + 60, box.y + box.height / 2);
    await browser.mouse.down();
    await browser.mouse.up();
    await browser.keyboard.up("Alt");
    await browser.locator(composer(pane(b))).waitFor();
    await browser.locator(composer(pane(a))).tap();
    await settles("Aa* | Bb");

    await browser.keyboard.press("Meta+Alt+ArrowRight");
    await settles("Aa | Bb*");
    await browser.keyboard.press("Meta+Alt+ArrowRight");
    await settles("Aa | Bb*");
    await browser.keyboard.press("Meta+Alt+Shift+ArrowLeft");
    await settles("Bb* | Aa");
    await browser.keyboard.press("Meta+Alt+Shift+ArrowRight");
    await settles("Aa | Bb*");
    await browser.locator(composer(pane(a))).tap();
    await settles("Aa* | Bb");
    await browser.locator(composer(pane(b))).tap();
    await settles("Aa | Bb*");

    // A click on plain chat makes its pane active; selecting its text does not.
    const isActive = (thread: Thread) => `${pane(thread)} [data-split-pane-header="active"]`;
    const reply = (await browser.locator(`${pane(a)} .chat-markdown p`).first().boundingBox())!;
    await browser.mouse.move(reply.x + 2, reply.y + 10);
    await browser.mouse.down();
    await browser.mouse.move(reply.x + 30, reply.y + 10);
    await browser.mouse.move(reply.x + 60, reply.y + 10);
    await browser.mouse.up();
    expect(await browser.evaluate(() => String(getSelection()).length > 2)).toBe(true);
    expect(await browser.locator(isActive(a)).count()).toBe(0);
    await browser.evaluate(() => {
      getSelection()?.removeAllRanges();
      return null;
    });
    const chat = (await browser
      .locator(`${pane(a)} .messages-timeline-scroll`)
      .first()
      .boundingBox())!;
    await browser.mouse.move(chat.x + 14, chat.y + chat.height / 2);
    await browser.mouse.down();
    await browser.mouse.up();
    await browser.locator(isActive(a)).waitFor();
    await browser.locator(composer(pane(b))).tap();
    await browser.locator(isActive(b)).waitFor();

    // Making a pane active builds the other one's chat again, which must not leave a blank frame.
    await browser.evaluate(() => {
      const watched = window as unknown as { splitFrames: number; splitBlanks: string[] };
      watched.splitFrames = 0;
      watched.splitBlanks = [];
      const check = () => {
        watched.splitFrames += 1;
        for (const pane of document.querySelectorAll<HTMLElement>("[data-split-pane]")) {
          const view = pane.getBoundingClientRect();
          const shows = [
            ...pane.querySelectorAll<HTMLElement>("[data-timeline-row-id], [data-split-picture]"),
          ].some((row) => {
            const box = row.getBoundingClientRect();
            const isInView = box.height > 0 && box.bottom > view.top && box.top < view.bottom;
            return (
              isInView && row.checkVisibility({ opacityProperty: true, visibilityProperty: true })
            );
          });
          if (!shows) watched.splitBlanks.push(`frame ${watched.splitFrames}`);
        }
        requestAnimationFrame(check);
      };
      return requestAnimationFrame(check);
    });
    for (const thread of [a, b]) {
      await browser.locator(`${pane(thread)} [data-split-pane-header] > :first-child`).tap();
      await browser.locator(`${pane(thread)} [data-split-pane-header="active"]`).waitFor();
      await browser.locator("[data-split-picture]").waitFor({ state: "detached" });
    }
    expect(
      await browser.evaluate(() =>
        (window as unknown as { splitBlanks: string[] }).splitBlanks.join(", "),
      ),
    ).toBe("");
    await browser.locator(composer(pane(b))).tap();

    // Zoom fills the screen with the pane that has the keyboard, and comes back.
    await browser.keyboard.press("Meta+Alt+z");
    await browser.locator(pane(a)).waitFor({ state: "hidden" });
    expect((await layout()).replace("*", "")).toBe("Bb");
    await app.screenshot("zoomed");
    await browser.locator('[aria-label="Back to split view"]').tap();
    await browser.locator(pane(a)).waitFor();
    expect((await layout()).replace("*", "")).toBe("Aa | Bb");
    await browser.locator(`${pane(a)} [data-split-pane-header] > :first-child`).dblclick();
    await browser.locator(pane(b)).waitFor({ state: "hidden" });
    expect((await layout()).replace("*", "")).toBe("Aa");
    await browser.locator(`${pane(a)} [data-split-pane-header] > :first-child`).dblclick();
    await browser.locator(pane(b)).waitFor();

    // A new thread joins the split and keeps its pane once sent.
    await browser.keyboard.press("Meta+n");
    await browser.locator(`${activePane}:has-text("New thread")`).waitFor();
    await browser.locator(composer(activePane)).waitFor();
    await app.screenshot("new-thread");
    expect((await layout()).replace("*", "")).toBe("Aa | Bb | New thread");
    await browser.locator(composer(activePane)).tap();
    await browser.keyboard.type("hello from a pane");
    await browser.locator(`${pane(a)} [data-split-pane-header] > :first-child`).tap();
    const draft = browser.locator("[data-split-draft]");
    await draft.waitFor();
    await app.screenshot("idle-draft");
    expect(((await draft.textContent()) ?? "").includes("hello from a pane")).toBe(true);
    await draft.tap();
    await browser.locator(composer(activePane)).waitFor();
    await browser.locator(composer(activePane)).tap();
    await browser.keyboard.press("Enter");
    await browser
      .locator(`${activePane} [data-message-role], ${activePane} :text("fixture turn")`)
      .first()
      .waitFor();
    await app.screenshot("sent-draft");
    expect(await browser.locator("[data-split-pane]").count()).toBe(3);
    expect(await browser.locator("[data-split-row]").count()).toBe(3);
    expect(await browser.evaluate(() => location.pathname.startsWith("/draft/"))).toBe(false);
    await browser.reload();
    await browser.locator(composer(pane(b))).waitFor();
    expect(await browser.locator("[data-split-pane]").count()).toBe(3);

    // Closing works on the pane that has the keyboard, then on the open one.
    await browser.locator(composer(pane(b))).tap();
    await browser.keyboard.press("Meta+\\");
    await browser.locator(pane(b)).waitFor({ state: "hidden" });
    expect(await browser.locator("[data-split-pane]").count()).toBe(2);
    await browser.keyboard.press("Meta+\\");
    await browser.locator("[data-split-pane-header]").first().waitFor({ state: "hidden" });
    expect(await browser.locator("[data-split-pane]").count()).toBe(1);

    // From a single thread, the split button starts one beside it.
    await t3.open(a);
    await browser.locator(composer(pane(a))).waitFor();
    await browser.locator('[aria-label="Split view"]').first().tap();
    await browser.locator(':text("New thread here")').first().tap();
    await browser.locator(`${activePane}:has-text("New thread")`).waitFor();
    expect((await layout()).replace("*", "")).toBe("Aa | New thread");
  },
);
