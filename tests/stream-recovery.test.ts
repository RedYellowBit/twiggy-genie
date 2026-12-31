import test from "node:test";
import assert from "node:assert/strict";
import { completion } from "../server/model.js";
import { prepareBatch, responsesCalls } from "../server/stream-tools.js";
import { events } from "./responses-fixture.js";
import { reconcile } from "../server/receipts.js";

process.env.LLM_API_KEY = "fixture";
process.env.LLM_MODEL = "offline";
process.env.LLM_BASE_URL = "https://fixture.invalid/v1";
const allowed = new Set(["add_to_cart", "view_cart"]);

test("Responses yields no work until terminal snapshot matches both calls", async () => {
  let dispatched = 0;
  async function* frames() {
    for (const e of events()) {
      assert.equal(dispatched, 0);
      yield e;
    }
  }
  for (const { args } of prepareBatch(
    await responsesCalls(frames()),
    allowed,
  )) {
    if (!dispatched++) assert.equal(args.dish_id, "D0001");
  }
  assert.equal(dispatched, 2);
});
for (const [label, corrupt] of Object.entries<(a: any[]) => void>({
  "missing completion": (a) => {
    a.pop();
  },
  "no argument done": (a) => a.splice(6, 1),
  "wrong item": (a) => (a[2].item_id = "other"),
  "duplicate call ID": (a) => (a[1].item.call_id = "one"),
  "incomplete snapshot": (a) => (a.at(-1).response.status = "incomplete"),
  "changed final payload": (a) =>
    (a.at(-1).response.output[0].arguments = "{}"),
  "failure after arguments": (a) =>
    a.splice(-1, 0, { type: "response.failed" }),
  "late delta": (a) => a.splice(-1, 0, a[2]),
})) {
  test("Responses rejects " + label, async () => {
    const input = events();
    corrupt(input);
    await assert.rejects(responsesCalls(input));
  });
}
test("a malformed or unauthorized second tool blocks earlier edits", async () => {
  const calls = await responsesCalls(events());
  const last = calls[1].function;
  for (const [name, args] of [
    ["view_cart", "{"],
    ["view_cart", ""],
    ["view_cart", '{"unknown":1}'],
    ["place_order", JSON.stringify({ confirmation_id: "a".repeat(43) })],
  ]) {
    last.name = name;
    last.arguments = args;
    let edits = 0;
    assert.throws(() => {
      for (const _ of prepareBatch(calls, new Set([...allowed, "place_order"])))
        edits++;
    });
    assert.equal(edits, 0);
  }
});
for (const reason of ["length", "content_filter", "tool_calls"]) {
  test("Chat interleaved calls with terminal " + reason, async (t) => {
    const chunks = [
      {
        index: 0,
        id: "a",
        function: { name: "add_to_cart", arguments: '{"dish_id":"D0' },
      },
      { index: 1, id: "b", function: { name: "view_cart", arguments: "{" } },
      { index: 0, function: { arguments: '001"}' } },
      { index: 1, function: { arguments: "}" } },
    ];
    const body =
      [
        ...chunks.map((c) => ({ delta: { tool_calls: [c] } })),
        { delta: {}, finish_reason: reason },
      ]
        .map((c) => "data: " + JSON.stringify({ choices: [c] }) + "\n\n")
        .join("") + "data: [DONE]\n\n";
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(body, {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    const res = completion([], [], () => {}, AbortSignal.timeout(2000));
    if (reason !== "tool_calls") await assert.rejects(res, /Unsuccessful/);
    else
      assert.equal(
        prepareBatch((await res).calls, allowed)[0].args.dish_id,
        "D0001",
      );
  });
}
test("transport reconciliation is bounded", async () => {
  let n = 0;
  await assert.rejects(
    reconcile("fixture", async () => {
      n++;
      throw Error("timeout");
    }),
    /timeout/,
  );
  assert.equal(n, 2);
});

test("Chat rejects identity changes and edits after a terminal choice", async (t) => {
  const first = {
    delta: {
      tool_calls: [
        {
          index: 0,
          id: "one",
          function: { name: "view_cart", arguments: "{}" },
        },
      ],
    },
  };
  const finish = { delta: {}, finish_reason: "tool_calls" };
  let body = "";
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(body, { headers: { "content-type": "text/event-stream" } }),
  );
  for (const events of [
    [first, finish, first],
    [first, { delta: { tool_calls: [{ index: 0, id: "two" }] } }],
  ]) {
    body =
      events
        .map((c) => "data: " + JSON.stringify({ choices: [c] }) + "\n\n")
        .join("") + "data: [DONE]\n\n";
    await assert.rejects(
      completion([], [], () => {}, AbortSignal.timeout(2000)),
      /Choice after|Invalid call fragment/,
    );
  }
});
