// For swapui.com's preview only: opens the sample thread on screen in a split with three others.
// It is never part of an install.
(() => {
  const KEY = "t3code:thread-split:v1";
  const [, environmentId, threadId] = location.pathname.split("/").map(decodeURIComponent);
  globalThis.swapuiDemo ??= {};
  globalThis.swapuiDemo.focus = "[data-thread-split-main]:has([data-split-pane-header])";
  if (!threadId || environmentId === "draft" || localStorage.getItem(KEY)) return;
  const open = `${environmentId}:${threadId}`;
  // The sidebar names the other threads once it has loaded, and the split is read at the start.
  const look = setInterval(() => {
    const keys = [...document.querySelectorAll("[data-sidebar-row]")]
      .map((row) => row.dataset.sidebarRow)
      .filter((key) => key.startsWith(`${environmentId}:`) && key !== open && !key.endsWith(":more"));
    const others = [...new Set(keys)].slice(0, 3);
    if (others.length === 0) return;
    clearInterval(look);
    localStorage.setItem(KEY, JSON.stringify([open, others[0], others[1] ?? open, others[2] ?? others[0]]));
    location.reload();
  }, 100);
})();
