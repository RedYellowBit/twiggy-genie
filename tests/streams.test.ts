import test from "node:test";
import assert from "node:assert/strict";
import { completion } from "../server/model.js";

process.env.LLM_API_KEY = "fixture";
process.env.LLM_BASE_URL = "https://fixture.invalid/v1";
process.env.LLM_MODEL = "fixture";

function chunk(index: number, id?: string, args = "{}") {
  const tool = { index, id, function: { name: id ? "view_cart" : "", arguments: args } };
  return "data: " + JSON.stringify({ choices: [{ delta: { tool_calls: [tool] } }] }) + "\n\n";
}
const done = "data: [DONE]\n\n";
const cases = [
  ["truncated", chunk(0, "a"), /Incomplete/],
  ["duplicate ID", chunk(0, "a") + chunk(1, "a") + done, /duplicate/],
  ["sparse", chunk(1, "b") + done, /Invalid/],
  ["oversized", chunk(99999, "b") + done, /index/],
  ["fragmented", chunk(0, "a", "{") + chunk(0, undefined, "}") + done, null],
] as const;

for (const [label, body, error] of cases) {
  test("offline stream: " + label, async (t) => {
    const mock = t.mock.method(globalThis, "fetch", async () =>
      new Response(body, { headers: { "content-type": "text/event-stream" } }));
    const request = completion([], [], () => {}, AbortSignal.timeout(2000));
    if (error) await assert.rejects(request, error);
    else assert.equal((await request).calls[0].function.arguments, "{}");
    assert.equal(mock.mock.callCount(), 1);
  });
}
