// Made-up conversations for the recordings, in the format of T3 Code's own replay agent.
// The first turn is there when a recording starts; the second plays live.
const say = (text) => ({ update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } });
const think = (text) => ({ update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text } } });
let calls = 0;
function tool(kind, title, rawInput, result, afterMs = 700) {
  const toolCallId = `demo-${++calls}`;
  return [
    { update: { sessionUpdate: "tool_call", toolCallId, kind, title, status: "in_progress", rawInput } },
    {
      afterMs,
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: result } }],
      },
    },
  ];
}
const read = (file, result = "") => tool("read", `Read ${file}`, { path: `<workspace>/${file}` }, result, 400);
const run = (command, result, afterMs = 1200) => tool("execute", command, { command }, result, afterMs);

const CONVERSATIONS = {
  storefront: [
    [
      ...read("src/checkout/Summary.tsx"),
      say(
        "The order summary shifts because the shipping price arrives late. I gave its row a fixed height and a skeleton.\n\n- **Layout shift:** 0.21 → 0.01\n- **Files:** `Summary.tsx`, `useShipping.ts`\n\nWant me to do the same for the promo code field?",
      ),
    ],
    [
      think("The promo field mounts after the price loads. I will reserve its space too."),
      ...read("src/checkout/PromoCode.tsx"),
      ...run("pnpm test checkout", " ✓ checkout/summary.test.tsx (8 tests)\n ✓ checkout/promo.test.tsx (5 tests)\n\n Tests  13 passed (13)"),
      say(
        "Done. The promo field keeps its space from the first paint, so nothing below it moves.\n\n1. `PromoCode.tsx` renders its frame at once\n2. The apply button stays disabled until prices load\n3. Two new tests cover slow and failed responses\n\nAll 13 checkout tests pass. I also noticed the **Pay** button can be pressed twice on slow networks. I can guard it next.",
      ),
    ],
  ],
  "billing-api": [
    [
      ...run("pnpm vitest run webhooks", " ✓ webhooks/retry.test.ts (11 tests)\n\n Tests  11 passed (11)"),
      say(
        "Failed webhooks now retry five times, with a longer wait each time.\n\n```ts\nconst wait = Math.min(2 ** attempt * 30, 3600);\nawait queue.add(event, { delay: wait });\n```\n\nEach attempt keeps the same idempotency key, so nobody is charged twice.",
      ),
    ],
    [
      ...read("src/webhooks/deliver.ts"),
      ...run("pnpm db:migrate --dry-run", "1 migration to run\n  + webhook_attempts (event_id, attempt, status, sent_at)"),
      say(
        "The dry run looks right: one new table, and nothing existing changes.\n\nI added a dashboard query for failed deliveries:\n\n| Status | Last 24 h |\n| --- | --- |\n| Delivered | 4,812 |\n| Retried, then delivered | 37 |\n| Gave up | 0 |\n\nReady to run the migration on staging when you are.",
      ),
    ],
  ],
  "docs-site": [
    [
      ...read("content/quickstart.md"),
      say(
        "I rewrote the quickstart around one task: **send your first invoice in five minutes**.\n\n- Setup went from 9 steps to 4\n- Every code sample now runs as shown\n- API reference links moved to the end",
      ),
    ],
    [
      ...run("pnpm check-links", "Checked 214 links\n  2 broken"),
      say(
        "Two links were broken, both to a page that was renamed. I fixed them and added a redirect for anyone with the old address.\n\nNext I'll add the **testing webhooks** section you asked for. It will cover:\n\n- Sending a test event\n- Reading the signature header\n- What a retry looks like",
      ),
    ],
  ],
  "mobile-app": [
    [
      ...read("lib/sync/queue.ts"),
      say(
        "Edits made offline now wait in a queue and send in order once the phone is back online.\n\nIf the same note changed on another device, the app keeps **both versions** and asks which one to keep.",
      ),
    ],
    [
      ...run("pnpm test:e2e offline", " ✓ edits offline, then syncs (4.2s)\n ✓ keeps both versions on conflict (3.8s)", 1600),
      say(
        "Both offline tests pass on the simulator.\n\nOne thing I changed on the way: the sync badge used to flash on every keystroke. It now waits until you stop typing.\n\nShould I turn this on for the beta group?",
      ),
    ],
  ],
};

const line = (value) => JSON.stringify(value);

/** A few words at a time. Every answer takes about as long, so the four agents write at once. */
function paced(entry) {
  const text = entry.update.content?.text;
  if (entry.update.sessionUpdate !== "agent_message_chunk" || !text) return [entry];
  const pieces = text.match(/(?:\S+\s*){1,2}/g) ?? [text];
  const afterMs = Math.round(10_000 / pieces.length);
  return pieces.map((piece) => ({ afterMs, ...say(piece) }));
}
/** The transcript file for one project, as the replay agent reads it. */
export function transcript(project) {
  return [
    line({ type: "transcript_start", provider: "acpRegistry", protocol: "acp.ndjson-jsonrpc", version: "1", scenario: `demo_${project}` }),
    ...CONVERSATIONS[project].flatMap((turn, index) => [
      line({ type: "expect_outbound", frame: { kind: "request", method: "session/prompt", params: "<any>" } }),
      ...(index === 0 ? turn : turn.flatMap(paced)).map(({ update, afterMs }) =>
        line({
          type: "emit_inbound",
          ...(afterMs === undefined ? {} : { afterMs }),
          frame: { kind: "notification", method: "session/update", params: { sessionId: "demo", update } },
        }),
      ),
      line({ type: "emit_inbound", frame: { kind: "response", method: "session/prompt", result: { stopReason: "end_turn" } } }),
    ]),
    "",
  ].join("\n");
}
