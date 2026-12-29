// What the four agents do in the benchmark, in the format of T3 Code's own replay agent.
const emit = (update, afterMs) =>
  JSON.stringify({
    type: "emit_inbound",
    ...(afterMs === undefined ? {} : { afterMs }),
    frame: { kind: "notification", method: "session/update", params: { sessionId: "bench", update } },
  });
const prompt = JSON.stringify({ type: "expect_outbound", frame: { kind: "request", method: "session/prompt", params: "<any>" } });
const end = JSON.stringify({ type: "emit_inbound", frame: { kind: "response", method: "session/prompt", result: { stopReason: "end_turn" } } });
const start = JSON.stringify({ type: "transcript_start", provider: "acpRegistry", protocol: "acp.ndjson-jsonrpc", version: "1", scenario: "quadrant_bench" });

const code = (index) =>
  `\`\`\`ts\nexport function total${index}(items: Item[]) {\n  const open = items.filter((item) => !item.paid);\n  return open.reduce((sum, item) => sum + item.price * item.count, 0);\n}\n\`\`\``;
const answer = (index) =>
  `### Step ${index + 1}\n\nThe total was computed in **three places**, and each one rounded in its own way. I moved it to \`total${index}\` and pointed every caller at it, so a change to the rule now happens once.\n\n${code(index)}\n\n- The cart and the receipt agree again\n- Discounts apply before tax, as the tests expect\n- Nothing else reads the old helper, so I removed it\n\nNext I will check the callers in the admin pages, since two of them format the number before they add it up.\n\n`;

/** About 25 words a second, a few at a time, as a hosted model streams. */
const streamed = (text) =>
  (text.match(/(?:\S+\s*){1,2}/g) ?? []).map((piece) => emit({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: piece } }, 80));

function toolCall(id, live) {
  const toolCallId = `bench-${id}`;
  const title = id % 2 === 0 ? "pnpm test totals" : `Read src/totals/part${id}.ts`;
  const output = Array.from({ length: 24 }, (_, line) => ` ✓ totals/case-${id}-${line}.test.ts (${line + 2} tests)`).join("\n");
  return [
    emit({ sessionUpdate: "tool_call", toolCallId, kind: id % 2 === 0 ? "execute" : "read", title, status: "in_progress", rawInput: { command: title } }, live ? 200 : 1),
    emit({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", content: [{ type: "content", content: { type: "text", text: output } }] }, live ? 700 : 1),
  ];
}

/** Three finished turns, so every thread has something to show. */
export const history = () =>
  [
    start,
    ...[0, 1, 2].flatMap((turn) => [
      prompt,
      ...[0, 1, 2, 3].flatMap((step) => [
        ...toolCall(turn * 10 + step, false),
        emit({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: answer(turn * 4 + step) } }, 1),
      ]),
      end,
    ]),
    "",
  ].join("\n");

/** One turn that streams for about three minutes, with a tool call or two between answers. */
export const longStream = () =>
  [
    start,
    prompt,
    ...Array.from({ length: 48 }, (_, step) => [...toolCall(100 + step * 2, true), ...toolCall(101 + step * 2, true), ...streamed(answer(step))]).flat(),
    end,
    "",
  ].join("\n");
