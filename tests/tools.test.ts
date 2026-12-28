import test from "node:test";
import assert from "node:assert/strict";
import { executor, replay } from "../server/tools.js";

test("trace replay contains outcomes only and rejects reordered events", async () => {
  const events: any[] = [];
  let calls = 0;
  const run = executor({callTool: async () => {
    if (++calls === 1) return {content: [], structuredContent: { value: "private" }};
    throw Error("lost");
  }}, new AbortController().signal, (_, e) => events.push(e));
  await run("view_cart", {});
  await assert.rejects(run("add_to_cart", { value: "private" }), /lost/);
  assert.equal(calls, 2);
  assert.equal(JSON.stringify(events).includes("private"), false);
  assert.deepEqual(replay(events).map(e => e.outcome), ["ok","unknown"]);
  assert.throws(() => replay(events.reverse()));
});
test("aborted turns and malformed results fail closed", async () => {
  const client = {callTool: async () => ({content: []})};
  await assert.rejects(executor(client, AbortSignal.abort(), () => {})("view_cart", {}), /abort/i);
  await assert.rejects(executor(client, new AbortController().signal, () => {})("view_cart", {}), /Missing/);
});
